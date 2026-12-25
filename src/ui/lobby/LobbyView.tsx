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
import { ONBOARDING_HINTS } from '../hud/onboardingHints.ts';
import { PlayerCrestIcon } from '../hud/PlayerCrestIcon.tsx';
import { AtlasButton } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { FriendRoomPanel } from './FriendRoomPanel.tsx';
import {
  buildNewGameOptions,
  CASH_GOAL_PRESETS,
  createRandomMapSeedTag,
  DEFAULT_LOBBY_DRAFT,
  formatSummaryMapBadge,
  formatVictoryModeBadge,
  getSelectedAiProfileDefs,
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
 * S01 羊皮纸 / 星海双主题开局航海日志大厅：
 * - 有有效 active-run 存档时置顶鎏金「继续上次战局」主卡，无存档或坏档回退时自动隐藏
 * - 完整自定义新局配置（昵称、1–5 AI、3 种胜利模式 + 3 档现金目标、2 档经济压力）
 * - 严禁出现 AI 难度分级、英雄职业、账号登录或商城入口
 * - 直达收藏图鉴（S15）与系统设置（S16）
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
  const seedRollCountRef = useRef(0);
  const [activeModal, setActiveModal] = useState<LobbyModalId | null>(null);
  const [audioSnap, setAudioSnap] = useState<AudioSnapshot>(() =>
    sharedAudioManager.getSnapshot(),
  );
  const submittingRef = useRef(false);

  const selectedAiProfiles = useMemo(
    () => getSelectedAiProfileDefs(draft.aiCount),
    [draft.aiCount],
  );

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
      {/* 顶部航海标题与局外工具栏 */}
      <header className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-2 sm:px-6 sm:pt-6">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-border-bronze bg-surface-parchment shadow-(--shadow-tile)">
            <AtlasIcon id="tile_start" size={26} />
          </span>
          <div>
            <h1 className="text-heading leading-tight text-ink-primary">{APP_COPY.gameTitle}</h1>
            <p className="text-caption text-ink-secondary">{APP_COPY.gameSubtitle}</p>
          </div>
        </div>

        <nav aria-label="大厅工具栏" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
              toggleBoardTheme();
            }}
            className="atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-border-bronze bg-surface-parchment px-3.5 text-caption font-semibold text-ink-primary shadow-(--shadow-tile) hover:bg-surface-parchment-alt"
          >
            <AtlasIcon
              id={boardTheme === 'astral' ? 'badge_weather_crystal_tide' : 'badge_weather_clear'}
              size={15}
            />
            {boardTheme === 'astral' ? '星海主题' : '羊皮纸主题'}
          </button>

          <button
            type="button"
            onClick={() => handleOpenModal('compendium')}
            aria-expanded={activeModal === 'compendium'}
            className="atlas-focus-ring relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-border-bronze bg-surface-parchment px-3.5 text-caption font-semibold text-ink-primary shadow-(--shadow-tile) hover:bg-surface-parchment-alt"
          >
            <AtlasIcon id="badge_vault" size={15} />
            收藏图鉴
            {compendiumUnseenCount > 0 && (
              <span
                aria-label="有新收录图鉴"
                className="h-2 w-2 rounded-full bg-danger"
              />
            )}
          </button>

          <button
            type="button"
            data-audio-ignore-unlock="true"
            onClick={() => handleOpenModal('settings')}
            aria-expanded={activeModal === 'settings'}
            className="atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-border-bronze bg-surface-parchment px-3.5 text-caption font-semibold text-ink-primary shadow-(--shadow-tile) hover:bg-surface-parchment-alt"
          >
            <AtlasIcon id="relic_titan_wrench" size={15} />
            系统设置
          </button>
        </nav>
      </header>

      {/* 主体卷轴容器 */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 pt-2 pb-8 sm:px-6">
        {/* 置顶鎏金「继续上次战局」主卡（无有效存档自动隐藏） */}
        {resumeState.hasResume && resumeState.summary && (
          <section
            aria-label="继续上次战局"
            className="rounded-2xl border-2 border-primary bg-surface-parchment p-4 shadow-(--shadow-drawer) sm:p-5"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-0.5 text-caption font-semibold text-ink-primary">
                    <AtlasIcon id="relic_junction_compass" size={13} />
                    上次航程已自动保存
                  </span>
                  <span className="rounded-full border border-border-hairline bg-surface-cloud px-2.5 py-0.5 text-caption text-ink-secondary">
                    {formatVictoryModeBadge(resumeState.summary)}
                  </span>
                  <span className="rounded-full border border-border-hairline bg-surface-cloud px-2.5 py-0.5 text-caption text-ink-secondary">
                    {resumeState.summary.pressureMode === 'standard' ? '标准硬核' : '舒缓囤积'}
                  </span>
                  <span className="rounded-full border border-border-hairline bg-surface-parchment-alt px-2.5 py-0.5 text-caption text-ink-secondary">
                    {formatSummaryMapBadge(resumeState.summary)}
                  </span>
                  {resumeState.summary.hasPendingInteraction && (
                    <span className="rounded-full border border-warning bg-warning-soft px-2.5 py-0.5 text-caption font-semibold text-warning">
                      待续决策中
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 pt-0.5">
                  <div className="flex items-center gap-1.5 text-title text-ink-primary">
                    <PlayerCrestIcon playerId="human" size={18} />
                    <span>{resumeState.summary.humanName}</span>
                    <span className="font-numeric-badge rounded bg-surface-parchment-alt px-2 py-0.5 text-primary-deep">
                      第 {resumeState.summary.turn} 回合
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-body text-ink-secondary">
                    <span className="inline-flex items-center gap-1">
                      <AtlasIcon id="badge_gold" size={15} />
                      净现金
                      <strong className="font-numeric-hud text-primary-deep">
                        {resumeState.summary.humanCash.toLocaleString('en-US')}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <AtlasIcon id="stamp_glacier" size={15} />
                      印章
                      <strong className="font-numeric-badge text-ink-primary">
                        {resumeState.summary.stampsCount}/{MAX_STAMPS}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      存活对手
                      <strong className="font-numeric-badge text-ink-primary">
                        {resumeState.summary.aliveAiCount}/{resumeState.summary.totalAiCount}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-col gap-2 sm:w-48">
                <AtlasButton
                  variant="primary"
                  disabled={remoteRoom !== null}
                  onClick={handleResumeRun}
                  className="min-h-[48px] w-full text-title"
                >
                  {remoteRoom !== null ? '请先离开好友房间' : '继续上次战局'}
                </AtlasButton>
              </div>
            </div>
          </section>
        )}

        {/* 「开启新航程」单机 / 好友联机开黑双模式配置面板 */}
        <section
          aria-label="开启新航程配置"
          className="rounded-2xl border border-border-bronze bg-surface-parchment p-4 shadow-(--shadow-hud) sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border-hairline pb-3">
            <div>
              <h2 className="text-heading text-ink-primary">
                {playModeTab === 'friend_room' ? '好友联机开黑' : '开启新航程'}
              </h2>
              <p className="mt-0.5 text-caption text-ink-secondary">
                {playModeTab === 'friend_room'
                  ? '无需账号登录 · 房间码 / 链接邀约 2–6 位好友实时对战，空位自动补性格 AI'
                  : '自定义领主称谓、浮空对手人数、胜利规则与经济压力，纯单机公平对弈'}
              </p>
            </div>
            <div
              role="tablist"
              aria-label="游玩模式切换"
              className="inline-flex rounded-xl border border-border-hairline bg-surface-cloud p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={playModeTab === 'solo'}
                disabled={remoteRoom !== null}
                title={remoteRoom !== null ? '请先离开当前好友房间后再切换单人远征' : undefined}
                onClick={() => {
                  if (remoteRoom !== null) return;
                  setPlayModeTab('solo');
                }}
                className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg px-4 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  playModeTab === 'solo'
                    ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                单人远征
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={playModeTab === 'friend_room'}
                onClick={() => setPlayModeTab('friend_room')}
                className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg px-4 text-caption font-semibold transition-colors ${
                  playModeTab === 'friend_room'
                    ? 'bg-primary text-ink-primary shadow-(--shadow-tile)'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                好友联机开黑
              </button>
            </div>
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
            className="space-y-5"
          >
            {/* 第一行：领主昵称 + AI 数量 */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  htmlFor="lobby-human-name"
                  className="block text-label text-ink-primary"
                >
                  领主昵称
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
                  className="atlas-focus-ring min-h-[44px] w-full rounded-lg border border-border-bronze bg-surface-cloud px-3.5 text-body text-ink-primary placeholder:text-ink-muted"
                />
                <p className="text-caption text-ink-muted">
                  最多 {MAX_HUMAN_NAME_LENGTH} 字，留空将使用默认称谓「领主」
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-label text-ink-primary">
                  对手人数（1–5 位性格 AI）
                </span>
                <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="AI 数量">
                  {AI_COUNT_CHOICES.map((count) => {
                    const active = draft.aiCount === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setDraft((prev) => ({ ...prev, aiCount: count }))}
                        className={`atlas-focus-ring font-numeric-hud min-h-[44px] cursor-pointer rounded-lg border transition-colors ${
                          active
                            ? 'border-border-bronze bg-primary text-ink-primary shadow-(--shadow-tile)'
                            : 'border-border-hairline bg-surface-cloud text-ink-secondary hover:bg-surface-parchment-alt'
                        }`}
                      >
                        {count}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {selectedAiProfiles.map((profile) => (
                    <span
                      key={profile.id}
                      className="inline-flex items-center gap-1 rounded-full border border-border-hairline bg-surface-cloud px-2 py-0.5 text-[11px] text-ink-secondary"
                    >
                      <PlayerCrestIcon playerId={profile.id} size={13} />
                      <span className="font-semibold text-ink-primary">{profile.name}</span>
                      <span>· {profile.archetype}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* 第一点五行：异形航图选择与过程化种子 */}
            <div className="space-y-2.5">
              <span className="block text-label text-ink-primary">
                异形浮空航图（预设主题包 / 种子过程化生成）
              </span>
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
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
                      className={`atlas-focus-ring flex min-h-[76px] cursor-pointer flex-col items-start justify-between rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-2 border-primary bg-surface-cloud shadow-(--shadow-tile)'
                          : 'border-border-hairline bg-surface-cloud/70 hover:bg-surface-parchment-alt'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-label text-ink-primary">{mapEntry.name}</span>
                        <span className="font-numeric-badge rounded-full border border-border-hairline bg-surface-parchment px-2 py-0.5 text-[11px] text-ink-secondary">
                          {mapEntry.nodeCountLabel} · {mapEntry.bridgeCountLabel}
                        </span>
                      </div>
                      <span className="mt-1 text-caption leading-snug text-ink-secondary">
                        {mapEntry.geometrySummary}
                      </span>
                    </button>
                  );
                })}
              </div>

              {draft.mapId === 'procedural' && (
                <div className="rounded-xl border border-border-hairline bg-surface-cloud/80 p-3">
                  <label
                    htmlFor="lobby-map-seed"
                    className="mb-1.5 block text-caption font-semibold text-ink-primary"
                  >
                    过程化群岛种子（同种子在任意设备生成 100% 一致拓扑）
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="lobby-map-seed"
                      type="text"
                      maxLength={MAX_MAP_SEED_LENGTH}
                      value={draft.mapSeed ?? ''}
                      onChange={(ev) =>
                        setDraft((prev) => ({ ...prev, mapSeed: ev.target.value }))
                      }
                      placeholder="输入任意文字或数字种子，例如 sky-voyage-1"
                      className="atlas-focus-ring min-h-[44px] flex-1 rounded-lg border border-border-bronze bg-surface-parchment px-3 text-body text-ink-primary placeholder:text-ink-muted"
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
                      className="min-h-[44px] shrink-0 px-4"
                    >
                      随机种子
                    </AtlasButton>
                  </div>
                </div>
              )}
            </div>

            {/* 第二行：胜利模式 + 三档现金目标 */}
            <div className="space-y-2.5">
              <span className="block text-label text-ink-primary">胜利模式</span>
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                role="radiogroup"
                aria-label="胜利模式"
              >
                {VICTORY_MODE_OPTIONS.map((opt) => {
                  const active = draft.victoryMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setDraft((prev) => ({ ...prev, victoryMode: opt.id }))}
                      className={`atlas-focus-ring flex min-h-[68px] cursor-pointer flex-col items-start justify-between rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-2 border-primary bg-surface-cloud shadow-(--shadow-tile)'
                          : 'border-border-hairline bg-surface-cloud/70 hover:bg-surface-parchment-alt'
                      }`}
                    >
                      <span className="text-label text-ink-primary">{opt.label}</span>
                      <span className="mt-1 text-caption leading-snug text-ink-secondary">
                        {opt.shortDesc}
                      </span>
                    </button>
                  );
                })}
              </div>

              {draft.victoryMode === 'dual' && (
                <div className="rounded-xl border border-border-hairline bg-surface-cloud/80 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-caption font-semibold text-ink-primary">
                      净现金胜利目标（回合初扣税后净现金达标）
                    </span>
                    <div
                      className="flex flex-wrap items-center gap-2"
                      role="radiogroup"
                      aria-label="现金胜利目标"
                    >
                      {CASH_GOAL_PRESETS.map((goal) => {
                        const active = draft.cashGoal === goal;
                        return (
                          <button
                            key={goal}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setDraft((prev) => ({ ...prev, cashGoal: goal }))}
                            className={`atlas-focus-ring font-numeric-badge inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-lg border px-3.5 transition-colors ${
                              active
                                ? 'border-border-bronze bg-primary text-ink-primary shadow-(--shadow-tile)'
                                : 'border-border-hairline bg-surface-parchment text-ink-secondary hover:bg-surface-parchment-alt'
                            }`}
                          >
                            <AtlasIcon id="badge_gold" size={14} />
                            {goal.toLocaleString('en-US')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 第三行：经济压力档位 */}
            <div className="space-y-2.5">
              <span className="block text-label text-ink-primary">经济压力档位</span>
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                role="radiogroup"
                aria-label="经济压力档位"
              >
                {PRESSURE_MODE_OPTIONS.map((opt) => {
                  const active = draft.pressureMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setDraft((prev) => ({ ...prev, pressureMode: opt.id }))}
                      className={`atlas-focus-ring flex min-h-[64px] cursor-pointer flex-col items-start justify-between rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-2 border-primary bg-surface-cloud shadow-(--shadow-tile)'
                          : 'border-border-hairline bg-surface-cloud/70 hover:bg-surface-parchment-alt'
                      }`}
                    >
                      <span className="text-label text-ink-primary">{opt.label}</span>
                      <span className="mt-1 text-caption leading-snug text-ink-secondary">
                        {opt.shortDesc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 提交行动区 */}
            <div className="flex flex-col items-stretch justify-between gap-3 border-t border-border-hairline pt-4 sm:flex-row sm:items-center">
              <p className="text-caption text-ink-muted">
                {resumeState.hasResume
                  ? '提示：开启新航程将覆盖本地保存的上次战局快照。'
                  : '每步操作均自动落盘，可随时关闭页面并在下次原位续玩。'}
              </p>
              <AtlasButton
                type="submit"
                variant="primary"
                className="min-h-[48px] px-8 text-title sm:w-auto"
              >
                扬帆启程
              </AtlasButton>
            </div>
          </form>
          )}
        </section>
      </main>

      {/* S15 局内/局外统一收藏图鉴与生涯战绩弹窗（单层互斥） */}
      <CompendiumModal
        isOpen={activeModal === 'compendium'}
        onClose={() => setActiveModal(null)}
        handleEscapeKey={false}
        onRecordUpdated={refreshCompendiumUnseenCount}
      />

      {/* S16 大厅系统设置弹窗（单层互斥） */}
      {activeModal === 'settings' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="系统设置"
          className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right fixed inset-0 z-40 flex items-center justify-center bg-scrim-ink/55 p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setActiveModal(null);
          }}
        >
          <div className="atlas-scrollbar max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-border-bronze bg-surface-parchment p-5 shadow-(--shadow-modal)">
            <div className="flex items-center justify-between gap-2 border-b border-border-hairline pb-3">
              <h2 className="text-heading text-ink-primary">系统设置</h2>
              <AtlasButton variant="secondary" onClick={() => setActiveModal(null)}>
                关闭
              </AtlasButton>
            </div>

            <div className="mt-4 space-y-3 text-body text-ink-secondary">
              <div className="space-y-2 rounded-xl border border-border-hairline bg-surface-cloud p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-label text-ink-primary">背景音乐歌单</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          audioSnap.muted
                            ? 'bg-danger-soft text-danger'
                            : audioSnap.isBgmPlaying
                              ? 'bg-success-soft text-success'
                              : audioSnap.isBgmLoading
                                ? 'bg-warning-soft text-warning'
                                : 'bg-surface-parchment-alt text-ink-secondary'
                        }`}
                      >
                        {audioSnap.muted
                          ? '已静音'
                          : audioSnap.bgmPaused
                            ? '已暂停'
                            : audioSnap.isBgmPlaying
                              ? '播放中'
                              : audioSnap.isBgmLoading
                                ? '加载中'
                                : '待播放'}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-caption text-ink-secondary">
                      {audioSnap.currentTrack?.title ?? '暂无曲目'}
                      {audioSnap.autoplayBlocked ? '（点击任意键解锁播放）' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.toggleOrderMode()}
                    className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {audioSnap.orderMode === 'sequential' ? '顺序播放' : '随机播放'}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.prevTrack()}
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    上一首
                  </button>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.toggleBgmPause()}
                    className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border text-caption ${
                      audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading)
                        ? 'border-border-bronze bg-primary font-semibold text-ink-primary hover:bg-primary-hover'
                        : 'border-border-bronze bg-surface-parchment text-ink-primary hover:bg-surface-parchment-alt'
                    }`}
                  >
                    {audioSnap.bgmPaused || (!audioSnap.isBgmPlaying && !audioSnap.isBgmLoading)
                      ? '播放'
                      : '暂停'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.nextTrack()}
                    className="atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border border-border-bronze bg-surface-parchment text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    下一首
                  </button>
                  <button
                    type="button"
                    onClick={() => sharedAudioManager.toggleMute()}
                    className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-md border text-caption ${
                      audioSnap.muted
                        ? 'border-danger bg-danger-soft text-danger'
                        : 'border-border-bronze bg-surface-parchment text-ink-primary hover:bg-surface-parchment-alt'
                    }`}
                  >
                    {audioSnap.muted ? '已静音' : '静音'}
                  </button>
                </div>

                <label className="flex min-h-[44px] items-center justify-between gap-3 text-caption text-ink-primary">
                  <span className="w-16 shrink-0">音乐音量</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioSnap.bgmVolume * 100)}
                    onChange={(ev) =>
                      sharedAudioManager.setBgmVolume(Number(ev.target.value) / 100)
                    }
                    className="min-h-[44px] flex-1 accent-primary"
                  />
                  <span className="font-numeric-badge w-10 text-right">
                    {Math.round(audioSnap.bgmVolume * 100)}%
                  </span>
                </label>

                <label className="flex min-h-[44px] items-center justify-between gap-3 text-caption text-ink-primary">
                  <span className="w-16 shrink-0">音效音量</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioSnap.sfxVolume * 100)}
                    onChange={(ev) =>
                      sharedAudioManager.setSfxVolume(Number(ev.target.value) / 100)
                    }
                    className="min-h-[44px] flex-1 accent-primary"
                  />
                  <span className="font-numeric-badge w-10 text-right">
                    {Math.round(audioSnap.sfxVolume * 100)}%
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-hairline bg-surface-cloud p-3">
                <div>
                  <div className="text-label text-ink-primary">画布主题</div>
                  <div className="text-caption text-ink-secondary">
                    切换星海星象与古卷云海双主题
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
                    toggleBoardTheme();
                  }}
                  className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption font-semibold text-primary-deep hover:bg-surface-parchment-alt"
                >
                  {boardTheme === 'astral' ? '星海星象' : '古卷云海'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-hairline bg-surface-cloud p-3">
                <div>
                  <div className="text-label text-ink-primary">减少动态效果</div>
                  <div className="text-caption text-ink-secondary">
                    关闭金币粒子爆发与高危边缘闪动，保留干净淡入淡出
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next =
                      reducedMotionOverride === null
                        ? true
                        : reducedMotionOverride === true
                          ? false
                          : null;
                    setReducedMotionOverride(next);
                  }}
                  className="atlas-focus-ring min-h-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                >
                  {reducedMotionOverride === null
                    ? '跟随系统'
                    : reducedMotionOverride
                      ? '已开启'
                      : '已关闭'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-hairline bg-surface-cloud p-3">
                <div>
                  <div className="text-label text-ink-primary">新手引导提示</div>
                  <div className="text-caption text-ink-secondary">
                    {!onboardingHintsDisabled && dismissedHintIds.length >= ONBOARDING_HINTS.length
                      ? '前 3 回合引导已全部阅毕，可点「重置」再次显示'
                      : '新局前 3 回合展示非阻塞核心规则轻引导'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!onboardingHintsDisabled && dismissedHintIds.length > 0 && (
                    <button
                      type="button"
                      onClick={resetOnboardingHints}
                      className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-hairline bg-surface-parchment px-3 text-caption text-ink-secondary hover:bg-surface-parchment-alt hover:text-ink-primary"
                    >
                      重置
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (onboardingHintsDisabled) {
                        resetOnboardingHints();
                      } else {
                        setOnboardingHintsDisabled(true);
                      }
                    }}
                    className="atlas-focus-ring min-h-[44px] min-w-[44px] shrink-0 cursor-pointer rounded-md border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary hover:bg-surface-parchment-alt"
                  >
                    {onboardingHintsDisabled ? '已关闭' : '已开启'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
