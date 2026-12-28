import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_BALANCE_CONFIG, type BalanceConfig } from '../../config/balance.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import {
  buildCompendiumCatalog,
  computeCompendiumTotals,
  getTabUnseenKeys,
  type CompendiumTabId,
} from '../../storage/compendium.ts';
import { gamePersistence } from '../../storage/persistence.ts';
import { createDefaultMetaCompendium, type MetaCompendiumRecord } from '../../storage/schemas.ts';
import { AtlasButton, IRREVERSIBLE_HOLD_MS } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { CloseButton } from '../primitives/CloseButton.tsx';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';

export interface CompendiumModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly balance?: BalanceConfig;
  readonly initialTab?: CompendiumTabId;
  /** 若由父级统一监听 Esc（如局内 PlayableBoardView），可传 false 避免重复处理 */
  readonly handleEscapeKey?: boolean;
  readonly onRecordUpdated?: (record: MetaCompendiumRecord) => void;
}

function loadFreshRecord(): MetaCompendiumRecord {
  const res = gamePersistence.loadMetaCompendium();
  return res.ok ? res.value : createDefaultMetaCompendium();
}

/**
 * S15 局内/局外统一收藏图鉴与四大生涯最高纪录（DESIGN.md compendium-record-modal）：
 * - 单层互斥模态，绝不中断局内回合或 pendingInteraction
 * - 顶部总收集进度条 + 5 大选项卡（道具 / 遗物 / 奇遇 / Lv.4 进化 / 生涯战绩）
 * - 已解锁卡展示彩色矢量图标 + SSOT 动态数值详情 + 首次查阅「新收录」徽标（查阅后自动清除持久化）
 * - 未解锁卡展示羊皮纸剪影 + 清晰获取途径线索
 * - 生涯战绩页展示 2×2 精装铭牌 + 800ms 长按防误触「清空本地战绩」
 */
export function CompendiumModal({
  isOpen,
  onClose,
  balance = DEFAULT_BALANCE_CONFIG,
  initialTab = 'items',
  handleEscapeKey = true,
  onRecordUpdated,
}: CompendiumModalProps) {
  const [activeTab, setActiveTab] = useState<CompendiumTabId>(initialTab);
  const [record, setRecord] = useState<MetaCompendiumRecord>(() => createDefaultMetaCompendium());
  const [sessionNewKeys, setSessionNewKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [resetNotice, setResetNotice] = useState(false);
  const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);
  const tabScrollWrapRef = useRef<HTMLDivElement | null>(null);
  const onRecordUpdatedRef = useRef(onRecordUpdated);
  onRecordUpdatedRef.current = onRecordUpdated;

  const catalog = useMemo(() => buildCompendiumCatalog(balance), [balance]);
  const totals = useMemo(() => computeCompendiumTotals(record, catalog), [record, catalog]);

  const markTabSeenAndPersist = useCallback(
    (sourceRecord: MetaCompendiumRecord, tab: CompendiumTabId): MetaCompendiumRecord => {
      if (tab === 'career') return loadFreshRecord();
      const result = gamePersistence.markCompendiumSeen(getTabUnseenKeys(sourceRecord, tab));
      return result.ok ? result.value : sourceRecord;
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      setSessionNewKeys(new Set());
      setResetNotice(false);
      return;
    }
    const fresh = loadFreshRecord();
    setSessionNewKeys(new Set(fresh.unseenIds));
    setResetNotice(false);
    setActiveTab(initialTab);
    const updated = markTabSeenAndPersist(fresh, initialTab);
    setRecord(updated);
    onRecordUpdatedRef.current?.(updated);
  }, [initialTab, isOpen, markTabSeenAndPersist]);

  useEffect(() => {
    if (!isOpen) return;
    const host = tabScrollWrapRef.current;
    const scroller = host?.querySelector<HTMLElement>('[role="tablist"]');
    if (!scroller) return;
    const updateFade = () => {
      setCanScrollTabsRight(
        scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 2,
      );
    };
    updateFade();
    scroller.addEventListener('scroll', updateFade, { passive: true });
    window.addEventListener('resize', updateFade);
    return () => {
      scroller.removeEventListener('scroll', updateFade);
      window.removeEventListener('resize', updateFade);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !handleEscapeKey) {
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleEscapeKey, isOpen, onClose]);

  const handleSelectTab = (tab: CompendiumTabId) => {
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    setActiveTab(tab);
    const updated = markTabSeenAndPersist(record, tab);
    setRecord(updated);
    onRecordUpdatedRef.current?.(updated);
  };

  const handleResetCompendium = () => {
    const res = gamePersistence.resetMetaCompendium();
    const fresh = res.ok ? res.value : createDefaultMetaCompendium();
    setRecord(fresh);
    setSessionNewKeys(new Set());
    setResetNotice(true);
    onRecordUpdated?.(fresh);
    runtimeBus.emit('audio:playSfx', { sfxId: 'wax_stamp' });
  };

  if (!isOpen) {
    return null;
  }

  const unlockedItemSet = new Set(record.unlockedItems);
  const unlockedRelicSet = new Set(record.unlockedRelics);
  const unlockedMysterySet = new Set(record.unlockedMysteries);
  const unlockedEvolutionSet = new Set(record.unlockedEvolutions);

  const tabs: ReadonlyArray<{
    readonly id: CompendiumTabId;
    readonly label: string;
    readonly countText?: string;
    readonly hasUnseen: boolean;
  }> = [
    {
      id: 'items',
      label: '道具',
      countText: `${unlockedItemSet.size}/${catalog.items.length}`,
      hasUnseen: totals.unseenByTab.items > 0,
    },
    {
      id: 'relics',
      label: '遗物',
      countText: `${unlockedRelicSet.size}/${catalog.relics.length}`,
      hasUnseen: totals.unseenByTab.relics > 0,
    },
    {
      id: 'mysteries',
      label: '奇遇',
      countText: `${unlockedMysterySet.size}/${catalog.mysteries.length}`,
      hasUnseen: totals.unseenByTab.mysteries > 0,
    },
    {
      id: 'evolutions',
      label: 'Lv.4 进化',
      countText: `${unlockedEvolutionSet.size}/${catalog.evolutions.length}`,
      hasUnseen: totals.unseenByTab.evolutions > 0,
    },
    {
      id: 'career',
      label: '生涯战绩',
      hasUnseen: false,
    },
  ];

  const hasAnyCareerRecord =
    record.career.totalGamesPlayed > 0 ||
    record.career.highestCash > 0 ||
    record.career.highestSingleSettlement > 0 ||
    record.career.fastestEliminationTurns !== null ||
    record.career.totalWins > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="收藏图鉴"
      className="atlas-animate-backdrop safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-50 flex items-center justify-center bg-scrim-ink/45 p-3 backdrop-blur-[3px] sm:p-4"
      onPointerDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="atlas-glass-panel atlas-animate-modal relative flex h-[min(680px,88dvh)] max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border">
        {/* 顶部标题栏 + 总收集进度条 */}
        <div className="shrink-0 border-b border-border-hairline/75 px-4 pt-4 pb-3 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AtlasIcon id="badge_vault" size={20} />
                <h2 className="text-heading text-ink-primary">收藏图鉴</h2>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                <span className="text-caption text-ink-secondary">总收集进度</span>
                <div
                  role="progressbar"
                  aria-label="总图鉴收集进度"
                  aria-valuenow={totals.unlockedCount}
                  aria-valuemin={0}
                  aria-valuemax={totals.totalCount}
                  className="h-2 w-36 overflow-hidden rounded-full bg-surface-parchment-deep sm:w-48"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${totals.percent}%` }}
                  />
                </div>
                <span className="font-numeric-badge text-caption font-semibold text-primary-deep">
                  {totals.unlockedCount}/{totals.totalCount} ({totals.percent}%)
                </span>
              </div>
            </div>

            <CloseButton ariaLabel="关闭收藏图鉴" onClick={onClose} />
          </div>

          {/* 5 大选项卡（未读红点绝对定位在右上角，仅在存在横向可滚余量时显示右边缘渐隐） */}
          <div ref={tabScrollWrapRef} className="relative mt-3 inline-block max-w-full">
            <SegmentedControl
              ariaLabel="图鉴分类"
              scrollable
              size="sm"
              value={activeTab}
              onChange={handleSelectTab}
              options={tabs.map((tab) => ({
                value: tab.id,
                label: tab.label,
                countText: tab.countText,
                hasUnseen: tab.hasUnseen,
              }))}
            />
            {canScrollTabsRight && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 rounded-r-xl bg-gradient-to-l from-surface-parchment/90 to-transparent"
              />
            )}
          </div>
        </div>

        {/* 主内容滚动区（紧凑排布，单卡高度压缩约 25%） */}
        <div className="atlas-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {activeTab === 'items' && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <details className="col-span-full rounded-xl border border-border-bronze/60 bg-surface-cloud p-3 text-caption text-ink-primary">
                <summary className="cursor-pointer font-bold text-primary-deep">战术指南 · 道具组合</summary>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  <li><strong>精准设伏</strong>　标记路口，用遥控骰子指定步数。抵达后在脚下部署自动猜拳机器人。</li>
                  <li><strong>要塞拦截</strong>　在自己的要塞放置绝对路障，截停经过的对手，让他们在这里结算过路费。</li>
                  <li><strong>封锁旁路</strong>　在必经路部署机器人，再到桥头用建桥/断桥令关闭旁路。自己经过机器人也要决斗。</li>
                  <li><strong>丰收套利</strong>　先用丰收大爆发收集资源，再用市场操盘书拉高卖价。留意本轮出售额度和递减。</li>
                  <li><strong>跨岛转产</strong>　用量子传送石前往自己的领地，在脚下使用地貌重塑卷，补足紧缺的资源。</li>
                  <li><strong>夺地加固</strong>　用强买折价券接手对方领地，再用远程敕建卷升级。记得留足升级费用。</li>
                </ul>
              </details>
              {catalog.items.map((item) => {
                const unlocked = unlockedItemSet.has(item.id);
                const isNew = unlocked && sessionNewKeys.has(item.key);
                return (
                  <article
                    key={item.id}
                    className={`relative flex flex-col rounded-xl border p-2.5 transition-colors ${
                      unlocked
                        ? 'border-border-bronze/75 bg-surface-cloud'
                        : 'border-border-hairline bg-surface-parchment-alt'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                            unlocked
                              ? 'border-border-bronze/60 bg-surface-parchment'
                              : 'border-border-hairline bg-surface-parchment-deep/65'
                          }`}
                        >
                          <AtlasIcon
                            id={item.iconId}
                            size={22}
                            className={unlocked ? '' : 'opacity-35 grayscale brightness-50'}
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-label text-ink-primary">
                            {unlocked ? item.name : '未收录战术道具'}
                          </h3>
                          {unlocked ? (
                            <div className="font-numeric-badge mt-0.5 inline-flex items-center gap-1 text-[11px] text-primary-deep">
                              <AtlasIcon id="badge_gold" size={11} />
                              <span>商店 {item.marketPrice.toLocaleString('en-US')}</span>
                            </div>
                          ) : (
                            <div className="mt-0.5 text-[11px] text-ink-secondary">
                              尚未发现
                            </div>
                          )}
                        </div>
                      </div>
                      {isNew && (
                        <span className="shrink-0 rounded-full border border-primary bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-deep">
                          新收录
                        </span>
                      )}
                    </div>

                    {unlocked ? (
                      <>
                        <p className="mt-1.5 text-caption leading-snug text-ink-primary">
                          {item.description}
                        </p>
                        <p className="mt-auto pt-1.5 text-[11px] leading-snug text-ink-secondary">
                          {item.sourceHint}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1.5 text-caption leading-snug text-ink-primary">
                        {item.sourceHint}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'relics' && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {catalog.relics.map((relic) => {
                const unlocked = unlockedRelicSet.has(relic.id);
                const isNew = unlocked && sessionNewKeys.has(relic.key);
                return (
                  <article
                    key={relic.id}
                    className={`relative flex flex-col rounded-xl border p-2.5 transition-colors ${
                      unlocked
                        ? 'border-border-bronze/75 bg-surface-cloud'
                        : 'border-border-hairline bg-surface-parchment-alt'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                            unlocked
                              ? 'border-relic/50 bg-relic-soft'
                              : 'border-border-hairline bg-surface-parchment-deep/65'
                          }`}
                        >
                          <AtlasIcon
                            id={relic.iconId}
                            size={22}
                            className={unlocked ? '' : 'opacity-35 grayscale brightness-50'}
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-label text-ink-primary">
                            {unlocked ? relic.name : '未收录永久遗物'}
                          </h3>
                          <div className="mt-0.5 text-[11px] text-relic">
                            {unlocked ? '永久被动' : '秘宝剪影'}
                          </div>
                        </div>
                      </div>
                      {isNew && (
                        <span className="shrink-0 rounded-full border border-primary bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-deep">
                          新收录
                        </span>
                      )}
                    </div>

                    {unlocked ? (
                      <>
                        <p className="mt-1.5 text-caption leading-snug text-ink-primary">
                          {relic.description}
                        </p>
                        <p className="mt-auto pt-1.5 text-[11px] leading-snug text-ink-secondary">
                          {relic.sourceHint}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1.5 text-caption leading-snug text-ink-primary">
                        {relic.sourceHint}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'mysteries' && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {catalog.mysteries.map((mystery) => {
                const unlocked = unlockedMysterySet.has(mystery.id);
                const isNew = unlocked && sessionNewKeys.has(mystery.key);
                return (
                  <article
                    key={mystery.id}
                    className={`relative flex flex-col rounded-xl border p-2.5 transition-colors ${
                      unlocked
                        ? 'border-border-bronze/75 bg-surface-cloud'
                        : 'border-border-hairline bg-surface-parchment-alt'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            unlocked
                              ? 'border-crystal/45 bg-crystal-soft'
                              : 'border-border-hairline bg-surface-parchment-deep/65'
                          }`}
                        >
                          <AtlasIcon
                            id={mystery.iconId}
                            size={20}
                            className={unlocked ? '' : 'opacity-35 grayscale brightness-50'}
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-label text-ink-primary">
                            {unlocked ? mystery.title : '未遭遇的奇遇裂隙'}
                          </h3>
                          <div className="text-[11px] text-crystal">
                            {unlocked ? '奇遇裂隙' : '待探索线索'}
                          </div>
                        </div>
                      </div>
                      {isNew && (
                        <span className="shrink-0 rounded-full border border-primary bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary-deep">
                          新收录
                        </span>
                      )}
                    </div>

                    {unlocked ? (
                      <div className="mt-1.5 space-y-1.5">
                        <p className="text-caption leading-snug text-ink-secondary">
                          {mystery.description}
                        </p>
                        <div className="rounded-lg border border-border-hairline bg-surface-parchment/85 px-2.5 py-1.5 text-[11px] leading-snug text-ink-primary">
                          <div>
                            <span className="font-semibold text-success">
                              稳妥 · {mystery.safeLabel}：
                            </span>
                            <span>{mystery.safeSummary}</span>
                          </div>
                          <div className="mt-0.5">
                            <span className="font-semibold text-warning">
                              冒险 · {mystery.riskyLabel}：
                            </span>
                            <span>{mystery.riskySummary}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-caption leading-snug text-ink-primary">
                        {mystery.sourceHint}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'evolutions' && (
            <div className="grid gap-3.5 sm:grid-cols-2">
              {catalog.evolutions.map((evo) => {
                const unlocked = unlockedEvolutionSet.has(evo.id);
                const isNew = unlocked && sessionNewKeys.has(evo.key);
                return (
                  <article
                    key={evo.id}
                    className={`relative flex flex-col rounded-xl border p-4 transition-colors ${
                      unlocked
                        ? 'border-border-bronze/80 bg-surface-cloud'
                        : 'border-border-hairline bg-surface-parchment-alt'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border ${
                            unlocked
                              ? 'border-border-bronze/60 bg-surface-parchment'
                              : 'border-border-hairline bg-surface-parchment-deep/65'
                          }`}
                        >
                          <AtlasIcon
                            id={evo.iconId}
                            size={38}
                            className={unlocked ? '' : 'opacity-35 grayscale brightness-50'}
                          />
                        </div>
                        <div>
                          <h3 className="text-title text-ink-primary">
                            {unlocked ? evo.name : '未解锁 Lv.4 进化'}
                          </h3>
                          <p className="mt-0.5 text-caption text-primary-deep">
                            {unlocked ? evo.subtitle : 'Lv.3 领地终极进化方向'}
                          </p>
                        </div>
                      </div>
                      {isNew && (
                        <span className="shrink-0 rounded-full border border-primary bg-primary/20 px-2 py-0.5 text-[10px] font-semibold text-primary-deep">
                          新收录
                        </span>
                      )}
                    </div>

                    {unlocked ? (
                      <div className="mt-3 space-y-2">
                        <p className="text-caption leading-relaxed text-ink-primary">
                          {evo.effectSummary}
                        </p>
                        <div className="font-numeric-badge rounded-lg border border-border-hairline bg-surface-parchment/85 px-3 py-2 text-[11px] text-ink-secondary">
                          {evo.costSummary}
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-caption leading-relaxed text-ink-primary">
                        {evo.sourceHint}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {activeTab === 'career' && (
            <div className="flex min-h-full flex-col justify-between gap-4">
              {!hasAnyCareerRecord ? (
                <div className="rounded-xl border border-border-bronze/75 bg-surface-cloud p-6 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border-bronze/60 bg-surface-parchment">
                    <AtlasIcon id="relic_junction_compass" size={26} />
                  </div>
                  <h3 className="mt-3 text-title text-ink-primary">暂无生涯纪录</h3>
                  <p className="mx-auto mt-1.5 max-w-md text-caption leading-relaxed text-ink-secondary">
                    完成首场对局后将自动记录最佳战绩
                  </p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border-bronze/75 bg-surface-cloud p-4">
                    <div className="flex items-center gap-2 text-caption text-ink-secondary">
                      <AtlasIcon id="badge_gold" size={16} />
                      <span>最高金币储备</span>
                    </div>
                    <div className="font-numeric-hud mt-2 text-2xl text-primary-deep">
                      {record.career.highestCash.toLocaleString('en-US')}
                    </div>
                    <div className="mt-1 text-[11px] text-ink-secondary">
                      单局持有金币峰值
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-bronze/75 bg-surface-cloud p-4">
                    <div className="flex items-center gap-2 text-caption text-ink-secondary">
                      <AtlasIcon id="badge_vault" size={16} />
                      <span>单次最高清算额</span>
                    </div>
                    <div className="font-numeric-hud mt-2 text-2xl text-primary-deep">
                      {record.career.highestSingleSettlement.toLocaleString('en-US')}
                    </div>
                    <div className="mt-1 text-[11px] text-ink-secondary">
                      单次回港印章清算最高收益
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-bronze/75 bg-surface-cloud p-4">
                    <div className="flex items-center gap-2 text-caption text-ink-secondary">
                      <AtlasIcon id="building_lv4_fortress" size={16} />
                      <span>最速淘汰回合</span>
                    </div>
                    <div className="font-numeric-hud mt-2 text-2xl text-ink-primary">
                      {record.career.fastestEliminationTurns !== null
                        ? `R${record.career.fastestEliminationTurns}`
                        : '--'}
                    </div>
                    <div className="mt-1 text-[11px] text-ink-secondary">
                      淘汰全部对手获胜的最短回合
                    </div>
                  </div>

                  <div className="rounded-xl border border-border-bronze/75 bg-surface-cloud p-4">
                    <div className="flex items-center gap-2 text-caption text-ink-secondary">
                      <AtlasIcon id="badge_star" size={16} />
                      <span>总胜局数</span>
                    </div>
                    <div className="font-numeric-hud mt-2 text-2xl text-success">
                      {record.career.totalWins.toLocaleString('en-US')}
                    </div>
                    <div className="font-numeric-badge mt-1 text-[11px] text-ink-secondary">
                      累计完赛 {record.career.totalGamesPlayed.toLocaleString('en-US')} 局
                    </div>
                  </div>
                </div>
              )}

              {/* 清空本地战绩（800ms 长按防误触；就地反馈避免被 z-50 弹窗遮挡） */}
              <div className="flex flex-col gap-3 rounded-xl border border-danger/35 bg-surface-parchment-alt/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-label text-ink-primary">清空本地战绩与图鉴</div>
                  <p className="mt-0.5 text-caption text-ink-secondary">
                    {resetNotice ? (
                      <span role="status" className="font-medium text-success">
                        已清空本地收藏图鉴与生涯战绩（不影响当前存档与设置）。
                      </span>
                    ) : (
                      '重置本机收藏图鉴与生涯战绩，不影响当前存档与设置。'
                    )}
                  </p>
                </div>
                <AtlasButton
                  variant="danger"
                  holdToConfirmMs={IRREVERSIBLE_HOLD_MS}
                  holdHint="长按 0.8 秒确认清空本地收藏图鉴与生涯战绩"
                  onClick={handleResetCompendium}
                  className="shrink-0"
                >
                  清空本地战绩
                </AtlasButton>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
