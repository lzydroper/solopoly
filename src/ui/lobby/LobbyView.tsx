import { VOYAGE_NAMES } from '../../config/voyage.ts';
import { VoyageRules } from './VoyageRules.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sharedAudioManager, type AudioSnapshot } from '../../audio/audioManager.ts';
import { APP_COPY } from '../../config/copyTemplates.ts';
import {
  MAX_AI_OPPONENTS,
  MAX_STAMPS,
  MIN_AI_OPPONENTS,
} from '../../config/constants.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import { loadRemoteSession } from '../../runtime/remoteSessionStorage.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { gamePersistence } from '../../storage/persistence.ts';
import { CompendiumModal } from '../compendium/CompendiumModal.tsx';
import { SettingsModal } from '../modals/SettingsModal.tsx';
import { AtlasButton } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';
import { FriendRoomPanel } from './FriendRoomPanel.tsx';
import {
  buildNewGameOptions,
  CASH_GOAL_PRESETS,
  createRandomMapSeedTag,
  DEFAULT_LOBBY_DRAFT,
  formatSummaryMapBadge,
  MAP_CATALOG,
  MAX_HUMAN_NAME_LENGTH,
  MAX_MAP_SEED_LENGTH,
  normalizeHumanName,
  parseRoomCodeFromSearch,
  PRESSURE_MODE_OPTIONS,
  rememberPreferredPlayerName,
  resolveLobbyResumeCard,
  resolvePreferredPlayerName,
  VICTORY_MODE_OPTIONS,
  type LobbyDraftConfig,
} from './lobbyModel.ts';

type LobbyModalId = 'compendium' | 'settings';
type LobbyPlayModeTab = 'solo' | 'friend_room';

const AI_COUNT_CHOICES = Array.from(
  { length: MAX_AI_OPPONENTS - MIN_AI_OPPONENTS + 1 },
  (_, idx) => MIN_AI_OPPONENTS + idx,
);

/**
 * S01 极简开局大厅（桌面端首屏 ~560px 内零滚动直达「开始远征」主按钮）：
 * - 有有效存档时置顶单行紧凑续玩横幅，无存档或坏档回退时自动隐藏
 * - 默认直显「昵称 + AI 对手」、「4 列地图卡」与折叠式「自定义规则（带一行实时摘要）」
 * - 直达收藏图鉴（S15）与共享系统设置（S16）
 */
export function LobbyView() {
  const startNewGame = useGameStore((s) => s.startNewGame);
  const hydrateSavedRun = useGameStore((s) => s.hydrateSavedRun);
  const remoteRoom = useGameStore((s) => s.remoteRoom);
  const compendiumUnseenCount = useGameStore((s) => s.compendiumUnseenCount);
  const refreshCompendiumUnseenCount = useGameStore((s) => s.refreshCompendiumUnseenCount);
  const enterGame = useUiStore((s) => s.enterGame);
  const boardTheme = useUiStore((s) => s.boardTheme);
  const toggleBoardTheme = useUiStore((s) => s.toggleBoardTheme);
  const reducedMotionOverride = useUiStore((s) => s.reducedMotionOverride);
  const setReducedMotionOverride = useUiStore((s) => s.setReducedMotionOverride);
  const onboardingHintsDisabled = useUiStore((s) => s.onboardingHintsDisabled);
  const dismissedHintIds = useUiStore((s) => s.dismissedHintIds);
  const setOnboardingHintsDisabled = useUiStore((s) => s.setOnboardingHintsDisabled);
  const resetOnboardingHints = useUiStore((s) => s.resetOnboardingHints);

  const initialInviteCode = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseRoomCodeFromSearch(window.location.search)
        : null,
    [],
  );
  const [playModeTab, setPlayModeTab] = useState<LobbyPlayModeTab>(() =>
    initialInviteCode !== null || remoteRoom !== null || loadRemoteSession() !== null
      ? 'friend_room'
      : 'solo',
  );
  const [resumeState, setResumeState] = useState(() => resolveLobbyResumeCard(gamePersistence));
  const [draft, setDraft] = useState<LobbyDraftConfig>(() => ({
    ...DEFAULT_LOBBY_DRAFT,
    humanName: resolvePreferredPlayerName(gamePersistence, MAX_HUMAN_NAME_LENGTH),
  }));
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const seedRollCountRef = useRef(0);
  const [activeModal, setActiveModal] = useState<LobbyModalId | null>(null);
  const [audioSnap, setAudioSnap] = useState<AudioSnapshot>(() =>
    sharedAudioManager.getSnapshot(),
  );
  const submittingRef = useRef(false);

  const rulesSummary = useMemo(() => {
    const mode = draft.voyage && draft.voyage !== 'classic' ? VOYAGE_NAMES[draft.voyage] + ' · ' : '';
    const victoryLabel =
      VICTORY_MODE_OPTIONS.find((opt) => opt.id === draft.victoryMode)?.label ?? '胜利';
    const pressureLabel =
      PRESSURE_MODE_OPTIONS.find((opt) => opt.id === draft.pressureMode)?.label ?? '标准硬核';
    if (draft.victoryMode === 'dual') {
      return `${mode}${victoryLabel} · ${draft.cashGoal.toLocaleString('en-US')}\u00a0金币 · ${pressureLabel}`;
    }
    return `${mode}${victoryLabel} · ${pressureLabel}`;
  }, [draft.cashGoal, draft.pressureMode, draft.victoryMode, draft.voyage]);

  useEffect(() => {
    refreshCompendiumUnseenCount();
    const unsubAudio = sharedAudioManager.subscribe(setAudioSnap);
    return () => {
      unsubAudio();
    };
  }, [refreshCompendiumUnseenCount]);

  useEffect(() => {
    if (activeModal === null) return;
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setActiveModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal]);

  const handleOpenModal = (modal: LobbyModalId): void => {
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    setActiveModal((prev) => (prev === modal ? null : modal));
  };

  const handleResumeRun = (): void => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    const loaded = gamePersistence.loadActiveRun();
    if (!loaded.ok || loaded.value === null) {
      submittingRef.current = false;
      setResumeState({
        hasResume: false,
        summary: null,
        corruptedDetected: !loaded.ok,
      });
      return;
    }
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    hydrateSavedRun(loaded.value.state);
    enterGame();
  };

  const handleStartNewVoyage = (): void => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
    rememberPreferredPlayerName(gamePersistence, draft.humanName);
    const options = buildNewGameOptions(draft);
    startNewGame(options);
    enterGame();
  };

  return (
    <div className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right atlas-scrollbar relative flex h-full w-full flex-col overflow-y-auto bg-surface-sky text-ink-primary">
      {/* 顶部标题与局外工具栏 */}
      <header className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2.5 px-4 pt-3 pb-2 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-2.5">
          <span className="atlas-glass-surface flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
            <AtlasIcon id="tile_start" size={24} />
          </span>
          <h1 className="text-heading leading-tight text-ink-primary">{APP_COPY.gameTitle}</h1>
        </div>

        <nav aria-label="大厅工具栏" className="lobby-tools flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
              toggleBoardTheme();
            }}
            className="atlas-focus-ring atlas-glass-surface inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-caption font-semibold text-ink-primary transition-colors hover:bg-surface-parchment-alt"
          >
            <AtlasIcon
              id={boardTheme === 'astral' ? 'badge_weather_crystal_tide' : 'badge_weather_clear'}
              size={15}
            />
            {boardTheme === 'astral' ? '星海星象' : '古卷云海'}
          </button>

          <button
            type="button"
            onClick={() => handleOpenModal('compendium')}
            aria-expanded={activeModal === 'compendium'}
            className="atlas-focus-ring atlas-glass-surface relative inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-caption font-semibold text-ink-primary transition-colors hover:bg-surface-parchment-alt"
          >
            <AtlasIcon id="badge_vault" size={15} />
            <span>收藏图鉴</span>
            {compendiumUnseenCount > 0 && (
              <span
                aria-label="有新收录图鉴"
                className="pointer-events-none absolute top-1 right-1.5 h-2 w-2 rounded-full bg-danger ring-1 ring-surface-parchment"
              />
            )}
          </button>

          <button
            type="button"
            data-audio-ignore-unlock="true"
            onClick={() => handleOpenModal('settings')}
            aria-expanded={activeModal === 'settings'}
            className="atlas-focus-ring atlas-glass-surface inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-caption font-semibold text-ink-primary transition-colors hover:bg-surface-parchment-alt"
          >
            <AtlasIcon id="relic_titan_wrench" size={15} />
            系统设置
          </button>
        </nav>
      </header>

      {/* 主体容器 */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-3 px-4 pt-1.5 pb-6 sm:px-6">
        {/* 置顶单行紧凑续玩横幅（无有效存档自动隐藏） */}
        {resumeState.hasResume && resumeState.summary && (
          <section
            aria-label="继续上次战局"
            className="lobby-resume atlas-glass-panel flex flex-col gap-2.5 rounded-2xl border border-primary/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-secondary">
              <span className="font-numeric inline-flex items-center gap-1.5 font-semibold text-ink-primary">
                <AtlasIcon id="relic_junction_compass" size={15} />
                第 {resumeState.summary.turn} 回合
              </span>
              <span className="truncate font-medium text-ink-primary">
                {formatSummaryMapBadge(resumeState.summary)}
                {resumeState.summary.voyage && resumeState.summary.voyage !== 'classic'
                  ? ' · ' + VOYAGE_NAMES[resumeState.summary.voyage] : ''}
              </span>
              <span className="font-numeric inline-flex items-center gap-1 text-primary-deep font-semibold">
                <AtlasIcon id="badge_gold" size={13} />
                {resumeState.summary.humanCash.toLocaleString('en-US')}
              </span>
              <span className="font-numeric inline-flex items-center gap-1">
                <AtlasIcon id="tile_checkpoint" size={13} />
                {resumeState.summary.stampsCount}/{MAX_STAMPS}
              </span>
            </div>

            <AtlasButton
              variant="primary"
              disabled={remoteRoom !== null}
              onClick={handleResumeRun}
              className="min-h-[40px] shrink-0 px-5 text-label"
            >
              {remoteRoom !== null ? '请先离开好友房间' : '继续战局'}
            </AtlasButton>
          </section>
        )}

        {/* 主配置卡（单人远征 / 好友联机） */}
        <section
          aria-label="开启新航程配置"
          className="lobby-config atlas-glass-panel rounded-2xl border p-4 sm:p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-border-hairline/70 pb-3">
            <SegmentedControl
              ariaLabel="游玩模式切换"
              value={playModeTab}
              onChange={(next) => {
                if (next === 'solo' && remoteRoom !== null) return;
                setPlayModeTab(next);
              }}
              options={[
                {
                  value: 'solo',
                  label: '单人远征',
                  disabled: remoteRoom !== null,
                  title: remoteRoom !== null ? '请先离开当前好友房间后再切换单人远征' : undefined,
                },
                { value: 'friend_room', label: '好友联机' },
              ]}
            />
          </div>

          {playModeTab === 'friend_room' ? (
            <FriendRoomPanel
              initialInviteCode={initialInviteCode}
              onPreferredNameSaved={(savedName) =>
                setDraft((prev) => ({
                  ...prev,
                  humanName: normalizeHumanName(savedName),
                }))
              }
            />
          ) : (
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                handleStartNewVoyage();
              }}
              className="space-y-4"
            >
              {/* 1. 昵称 + AI 对手并排 */}
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="lobby-human-name"
                    className="block text-label text-ink-primary"
                  >
                    昵称
                  </label>
                  <input
                    id="lobby-human-name"
                    type="text"
                    maxLength={MAX_HUMAN_NAME_LENGTH}
                    value={draft.humanName}
                    onChange={(ev) =>
                      setDraft((prev) => ({ ...prev, humanName: ev.target.value }))
                    }
                    placeholder="领主"
                    className="atlas-focus-ring min-h-[42px] w-full rounded-lg border border-border-bronze/80 bg-surface-cloud px-3 text-body text-ink-primary placeholder:text-ink-muted"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-label text-ink-primary">AI 对手</span>
                  <SegmentedControl
                    ariaLabel="AI 数量"
                    role="radiogroup"
                    fullWidth
                    value={String(draft.aiCount)}
                    onChange={(val) =>
                      setDraft((prev) => ({ ...prev, aiCount: Number(val) }))
                    }
                    options={AI_COUNT_CHOICES.map((count) => ({
                      value: String(count),
                      label: `${count} 位`,
                    }))}
                  />
                </div>
              </div>

              {/* 2. 紧凑 4 列地图卡 + 选中随机群岛时直显单行种子条 */}
              <div className="space-y-2">
                <span className="block text-label text-ink-primary">选择地图</span>
                <div
                  className="grid grid-cols-2 gap-2 lg:grid-cols-4"
                  role="radiogroup"
                  aria-label="选择浮空群岛地图"
                >
                  {MAP_CATALOG.map((mapEntry) => {
                    const active = draft.mapId === mapEntry.id;
                    return (
                      <button
                        key={mapEntry.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            mapId: mapEntry.id,
                          }))
                        }
                        className={`atlas-focus-ring flex min-h-[68px] cursor-pointer flex-col items-start justify-between rounded-xl border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-primary/80 bg-surface-cloud ring-2 ring-primary/35 shadow-(--shadow-tile)'
                            : 'border-border-hairline bg-surface-cloud/70 hover:bg-surface-parchment-alt'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1.5">
                          <span className="truncate text-label text-ink-primary">
                            {mapEntry.name}
                          </span>
                          <span className="font-numeric shrink-0 text-[11px] text-ink-muted">
                            {mapEntry.nodeCountLabel}
                          </span>
                        </div>
                        <span className="mt-1 truncate text-caption text-ink-secondary">
                          {mapEntry.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {draft.mapId === 'procedural' && (
                  <div className="flex flex-col gap-2 rounded-xl border border-border-hairline bg-surface-cloud/75 p-2.5 sm:flex-row sm:items-center">
                    <label
                      htmlFor="lobby-map-seed"
                      className="shrink-0 text-caption font-semibold text-ink-secondary"
                    >
                      地图种子
                    </label>
                    <input
                      id="lobby-map-seed"
                      type="text"
                      maxLength={MAX_MAP_SEED_LENGTH}
                      value={draft.mapSeed ?? ''}
                      onChange={(ev) =>
                        setDraft((prev) => ({ ...prev, mapSeed: ev.target.value }))
                      }
                      placeholder="例如 sky-voyage-1"
                      className="atlas-focus-ring min-h-[38px] flex-1 rounded-lg border border-border-bronze/75 bg-surface-parchment px-3 text-caption text-ink-primary placeholder:text-ink-muted"
                    />
                    <AtlasButton
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        seedRollCountRef.current += 1;
                        setDraft((prev) => ({
                          ...prev,
                          mapSeed: createRandomMapSeedTag(Date.now(), seedRollCountRef.current),
                        }));
                      }}
                      className="min-h-[38px] shrink-0 px-3 text-caption"
                    >
                      随机种子
                    </AtlasButton>
                  </div>
                )}
              </div>

              {/* 3. 折叠式「自定义规则」条（默认折叠，同行右侧一行摘要） */}
              <div className="rounded-xl border border-border-hairline/85 bg-surface-cloud/65">
                <button
                  type="button"
                  aria-expanded={rulesExpanded}
                  onClick={() => setRulesExpanded((prev) => !prev)}
                  className="atlas-focus-ring flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-left transition-colors hover:bg-surface-parchment-alt/55"
                >
                  <span className="shrink-0 text-label text-ink-primary">自定义规则</span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-numeric text-right text-caption text-ink-secondary text-balance [word-break:keep-all]">
                      {rulesSummary}
                    </span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      width={14}
                      height={14}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={`shrink-0 text-ink-muted transition-transform ${
                        rulesExpanded ? 'rotate-180' : ''
                      }`}
                    >
                      <path d="M4 6l4 4 4-4" />
                    </svg>
                  </div>
                </button>

                {rulesExpanded && (
                  <div className="space-y-3 border-t border-border-hairline/70 px-3.5 py-3">
                    <VoyageRules value={draft.voyage} onChange={voyage => setDraft(prev => ({ ...prev, voyage }))} />
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <span className="block text-caption font-semibold text-ink-secondary">
                          胜利模式
                        </span>
                        <SegmentedControl
                          ariaLabel="胜利模式"
                          role="radiogroup"
                          fullWidth
                          size="sm"
                          value={draft.victoryMode}
                          onChange={(mode) =>
                            setDraft((prev) => ({ ...prev, victoryMode: mode }))
                          }
                          options={VICTORY_MODE_OPTIONS.map((opt) => ({
                            value: opt.id,
                            label: opt.label,
                          }))}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-caption font-semibold text-ink-secondary">
                          经济压力
                        </span>
                        <SegmentedControl
                          ariaLabel="经济压力"
                          role="radiogroup"
                          fullWidth
                          size="sm"
                          value={draft.pressureMode}
                          onChange={(mode) =>
                            setDraft((prev) => ({ ...prev, pressureMode: mode }))
                          }
                          options={PRESSURE_MODE_OPTIONS.map((opt) => ({
                            value: opt.id,
                            label: opt.label,
                          }))}
                        />
                      </div>
                    </div>

                    {draft.victoryMode === 'dual' && (
                      <div className="space-y-1.5">
                        <span className="block text-caption font-semibold text-ink-secondary">
                          金币目标
                        </span>
                        <SegmentedControl
                          ariaLabel="金币目标"
                          role="radiogroup"
                          fullWidth
                          size="sm"
                          value={String(draft.cashGoal)}
                          onChange={(val) =>
                            setDraft((prev) => ({
                              ...prev,
                              cashGoal: Number(val) as (typeof CASH_GOAL_PRESETS)[number],
                            }))
                          }
                          options={CASH_GOAL_PRESETS.map((goal) => ({
                            value: String(goal),
                            label: goal.toLocaleString('en-US'),
                          }))}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 底部主行动区 */}
              <div className="lobby-launch flex flex-col items-stretch justify-between gap-2.5 border-t border-border-hairline/70 pt-3.5 sm:flex-row sm:items-center">
                <p className="text-caption text-ink-muted">
                  {resumeState.hasResume
                    ? '开启新局将覆盖上次本地存档'
                    : '进度自动保存'}
                </p>
                <AtlasButton
                  type="submit"
                  variant="primary"
                  className="min-h-[46px] px-8 text-title sm:w-auto"
                >
                  开始远征
                </AtlasButton>
              </div>
            </form>
          )}
        </section>
      </main>

      {/* S15 局内/局外统一收藏图鉴与生涯战绩弹窗 */}
      <CompendiumModal
        isOpen={activeModal === 'compendium'}
        onClose={() => setActiveModal(null)}
        handleEscapeKey={false}
        onRecordUpdated={refreshCompendiumUnseenCount}
      />

      {/* S16 统一系统设置弹窗 */}
      {activeModal === 'settings' && (
        <SettingsModal
          audioSnap={audioSnap}
          boardTheme={boardTheme}
          reducedMotionOverride={reducedMotionOverride}
          onboardingHintsDisabled={onboardingHintsDisabled}
          dismissedHintIds={dismissedHintIds}
          onClose={() => setActiveModal(null)}
          onToggleBoardTheme={() => {
            runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
            toggleBoardTheme();
          }}
          onSetReducedMotionOverride={setReducedMotionOverride}
          onSetOnboardingHintsDisabled={setOnboardingHintsDisabled}
          onResetOnboardingHints={resetOnboardingHints}
        />
      )}
    </div>
  );
}
