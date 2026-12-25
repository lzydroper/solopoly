import { useEffect, useMemo, useRef, useState } from 'react';
import { AI_PROFILES, AI_PROFILE_ORDER } from '../../config/aiProfiles.ts';
import {
  DEFAULT_MAP_ID,
  DEFAULT_PROCEDURAL_MAP_SEED,
  MAP_CATALOG,
  MAX_MAP_SEED_LENGTH,
  normalizeMapSeed,
} from '../../config/mapRegistry.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import {
  clearRemoteSession,
  loadRemoteSession,
  type RemoteSessionRecord,
} from '../../runtime/remoteSessionStorage.ts';
import {
  DEFAULT_ROOM_CONFIG,
  DEFAULT_TURN_DURATION_SEC,
  isValidRoomCode,
  MAX_ROOM_DISPLAY_NAME_LENGTH,
  MAX_ROOM_SEATS,
  normalizeRoomCode,
  normalizeRoomDisplayName,
  RoomJoinResultSchema,
  TURN_DURATION_PRESETS,
  type RoomConfig,
} from '../../runtime/roomProtocol.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { useUiStore } from '../../state/uiStore.ts';
import { gamePersistence } from '../../storage/persistence.ts';
import type { AiProfileId } from '../../types/ids.ts';
import { PlayerCrestIcon } from '../hud/PlayerCrestIcon.tsx';
import { AtlasButton } from '../primitives/AtlasButton.tsx';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import {
  buildFriendRoomStartValidation,
  buildRoomInviteUrl,
  CASH_GOAL_PRESETS,
  computeMaxAiFillCount,
  computeMinAiFillCount,
  createRandomMapSeedTag,
  PRESSURE_MODE_OPTIONS,
  rememberPreferredPlayerName,
  resolvePreferredPlayerName,
  VICTORY_MODE_OPTIONS,
} from './lobbyModel.ts';

interface FriendRoomPanelProps {
  readonly initialInviteCode: string | null;
  readonly onPreferredNameSaved?: (name: string) => void;
}

export function FriendRoomPanel({
  initialInviteCode,
  onPreferredNameSaved,
}: FriendRoomPanelProps) {
  const remoteRoom = useGameStore((s) => s.remoteRoom);
  const connectRemoteRoom = useGameStore((s) => s.connectRemoteRoom);
  const updateRemoteRoomConfig = useGameStore((s) => s.updateRemoteRoomConfig);
  const startRemoteRoomGame = useGameStore((s) => s.startRemoteRoomGame);
  const disconnectRemoteRoom = useGameStore((s) => s.disconnectRemoteRoom);

  const [displayName, setDisplayName] = useState(() =>
    resolvePreferredPlayerName(gamePersistence, MAX_ROOM_DISPLAY_NAME_LENGTH),
  );
  const [joinCodeInput, setJoinCodeInput] = useState(initialInviteCode ?? '');
  const [savedSession, setSavedSession] = useState<RemoteSessionRecord | null>(() =>
    loadRemoteSession(),
  );
  const [busyAction, setBusyAction] = useState<'create' | 'join' | 'reconnect' | null>(null);
  const [startingGame, setStartingGame] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [roomMapSeedInput, setRoomMapSeedInput] = useState<string>(DEFAULT_PROCEDURAL_MAP_SEED);
  const isEditingMapSeedRef = useRef(false);
  const seedRollCountRef = useRef(0);
  const mountedRef = useRef(true);
  const requestAbortRef = useRef<AbortController | null>(null);
  const joinCodeInputRef = useRef<HTMLInputElement | null>(null);
  const consumedInitialInviteRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (remoteRoom === null) {
      setSavedSession(loadRemoteSession());
    }
  }, [remoteRoom]);

  useEffect(() => {
    if (initialInviteCode && !consumedInitialInviteRef.current && remoteRoom === null) {
      consumedInitialInviteRef.current = true;
      setJoinCodeInput(initialInviteCode);
      joinCodeInputRef.current?.focus();
    }
  }, [initialInviteCode, remoteRoom]);

  const clearInviteRoomQueryParam = (): void => {
    if (typeof window === 'undefined' || !window.location?.search) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', nextUrl);
  };

  const snapshot = remoteRoom?.snapshot ?? null;

  useEffect(() => {
    if (
      !isEditingMapSeedRef.current &&
      snapshot?.config.mapId === 'procedural' &&
      typeof snapshot.config.mapSeed === 'string' &&
      snapshot.config.mapSeed.length > 0
    ) {
      setRoomMapSeedInput(snapshot.config.mapSeed);
    }
  }, [snapshot?.config.mapId, snapshot?.config.mapSeed]);

  useEffect(() => {
    if (
      remoteRoom === null ||
      remoteRoom.connectionStatus !== 'open' ||
      remoteRoom.lastRoomError !== null ||
      snapshot?.phase !== 'WAITING'
    ) {
      setStartingGame(false);
    }
  }, [remoteRoom, snapshot?.phase]);
  const isHost =
    remoteRoom !== null &&
    snapshot !== null &&
    remoteRoom.seatId === snapshot.hostSeatId;
  const humanSeats = useMemo(
    () => snapshot?.seats.filter((s) => !s.isAi) ?? [],
    [snapshot?.seats],
  );
  const humanCount = humanSeats.length;
  const minAiCount = computeMinAiFillCount(humanCount || 1);
  const maxAiCount = computeMaxAiFillCount(humanCount || 1);
  const seatPlayerOrder = useMemo(
    () => snapshot?.seats.map((s) => s.playerId) ?? [],
    [snapshot?.seats],
  );

  const handleCreateRoom = async (): Promise<void> => {
    if (busyAction !== null) return;
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    setBusyAction('create');
    setStatusError(null);
    try {
      const response = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          displayName: normalizeRoomDisplayName(displayName),
          config: DEFAULT_ROOM_CONFIG,
        }),
      });
      const json: unknown = await response.json();
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        useUiStore.getState().activeScreen !== 'lobby'
      ) {
        return;
      }
      if (!response.ok) {
        const msg =
          typeof json === 'object' && json !== null && 'message' in json
            ? String((json as { message?: unknown }).message ?? '建房失败')
            : '创建房间失败';
        setStatusError(msg);
        return;
      }
      const parsed = RoomJoinResultSchema.safeParse(json);
      if (!parsed.success) {
        setStatusError('服务端房间响应格式异常');
        return;
      }
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        useUiStore.getState().activeScreen !== 'lobby'
      ) {
        return;
      }
      const savedName = rememberPreferredPlayerName(gamePersistence, displayName);
      if (savedName) {
        onPreferredNameSaved?.(savedName);
      }
      runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
      connectRemoteRoom(parsed.data);
    } catch {
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      setStatusError('无法连接权威房间服务，请确认服务在线后重试');
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleJoinRoom = async (): Promise<void> => {
    if (busyAction !== null) return;
    const code = normalizeRoomCode(joinCodeInput);
    if (!isValidRoomCode(code)) {
      setStatusError('请输入有效的 6 位房间码（不含 0 / O / 1 / I）');
      return;
    }
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    setBusyAction('join');
    setStatusError(null);
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          displayName: normalizeRoomDisplayName(displayName, '远征好友'),
        }),
      });
      const json: unknown = await response.json();
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        useUiStore.getState().activeScreen !== 'lobby'
      ) {
        return;
      }
      if (!response.ok) {
        const msg =
          typeof json === 'object' && json !== null && 'message' in json
            ? String((json as { message?: unknown }).message ?? '加入房间失败')
            : '加入房间失败';
        setStatusError(msg);
        return;
      }
      const parsed = RoomJoinResultSchema.safeParse(json);
      if (!parsed.success) {
        setStatusError('服务端入房响应格式异常');
        return;
      }
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        useUiStore.getState().activeScreen !== 'lobby'
      ) {
        return;
      }
      const savedName = rememberPreferredPlayerName(gamePersistence, displayName);
      if (savedName) {
        onPreferredNameSaved?.(savedName);
      }
      runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
      connectRemoteRoom(parsed.data);
    } catch {
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      setStatusError('加入房间失败，请检查网络连接与房间码');
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleReconnectSavedRoom = async (session: RemoteSessionRecord): Promise<void> => {
    if (busyAction !== null) return;
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    setBusyAction('reconnect');
    setStatusError(null);
    try {
      const response = await fetch(
        `/api/rooms/${encodeURIComponent(session.roomCode)}/reconnect`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ sessionToken: session.sessionToken }),
        },
      );
      const json: unknown = await response.json();
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        useUiStore.getState().activeScreen !== 'lobby'
      ) {
        return;
      }
      if (response.status === 401 || response.status === 404) {
        clearRemoteSession();
        setSavedSession(null);
        const msg =
          typeof json === 'object' && json !== null && 'message' in json
            ? String((json as { message?: unknown }).message ?? '房间已关闭或重连凭证已失效')
            : '房间已关闭或重连凭证已失效';
        setStatusError(msg);
        return;
      }
      if (!response.ok) {
        const msg =
          typeof json === 'object' && json !== null && 'message' in json
            ? String((json as { message?: unknown }).message ?? '原位重连失败')
            : '原位重连失败';
        setStatusError(msg);
        return;
      }
      const parsed = RoomJoinResultSchema.safeParse(json);
      if (!parsed.success) {
        setStatusError('服务端重连响应格式异常');
        return;
      }
      runtimeBus.emit('audio:playSfx', { sfxId: 'page_flip' });
      connectRemoteRoom(parsed.data);
    } catch {
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      setStatusError('重连权威房间失败，请检查网络连接后重试');
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null;
      }
      if (mountedRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleCopyInviteLink = async (): Promise<void> => {
    if (!remoteRoom) return;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    const inviteUrl = buildRoomInviteUrl(origin, remoteRoom.roomCode);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(inviteUrl);
        setCopyStatus('邀请链接已复制，可直接发给好友入房');
        return;
      }
      setCopyStatus(`邀请链接：${inviteUrl}`);
    } catch {
      setCopyStatus(`请手动复制：${inviteUrl}`);
    }
  };

  const pushConfigUpdate = (nextConfig: RoomConfig): void => {
    if (!isHost) return;
    const res = updateRemoteRoomConfig(nextConfig);
    if (!res.ok) {
      setStatusError('房间尚未连接就绪，请稍后再试');
    } else {
      setStatusError(null);
    }
  };

  const handleToggleAiProfile = (profileId: AiProfileId): void => {
    if (!snapshot || !isHost) return;
    const current = snapshot.config.aiFillProfiles;
    const exists = current.includes(profileId);
    let nextProfiles: AiProfileId[];
    if (exists) {
      nextProfiles = current.filter((id) => id !== profileId);
      if (nextProfiles.length < minAiCount) {
        setStatusError(`当前真人仅 ${humanCount} 位，至少需保留 ${minAiCount} 位 AI 补足 2 人开局`);
        return;
      }
    } else {
      if (current.length >= maxAiCount) {
        setStatusError(`当前已有 ${humanCount} 位真人，最多补位 ${maxAiCount} 位 AI（上限 6 席）`);
        return;
      }
      nextProfiles = [...current, profileId];
    }
    pushConfigUpdate({
      ...snapshot.config,
      aiFillProfiles: nextProfiles,
    });
  };

  const handleSelectAiFillCount = (count: number): void => {
    if (!snapshot || !isHost) return;
    const clamped = Math.max(minAiCount, Math.min(maxAiCount, count));
    pushConfigUpdate({
      ...snapshot.config,
      aiFillProfiles: AI_PROFILE_ORDER.slice(0, clamped),
    });
  };

  if (remoteRoom && snapshot) {
    const startValidation = buildFriendRoomStartValidation(
      humanCount,
      snapshot.config.aiFillProfiles.length,
    );
    const activeError = remoteRoom.lastRoomError ?? statusError;

    return (
      <div className="space-y-5">
        {/* 房间号与邀请链接顶栏 */}
        <div className="flex flex-col gap-3 rounded-xl border-2 border-primary bg-surface-cloud/90 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption font-semibold text-ink-secondary">私密好友房间码</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  remoteRoom.connectionStatus === 'open'
                    ? 'bg-success-soft text-success'
                    : remoteRoom.connectionStatus === 'closed' ||
                        remoteRoom.connectionStatus === 'error'
                      ? 'bg-danger-soft text-danger'
                      : 'bg-warning-soft text-warning'
                }`}
              >
                {remoteRoom.connectionStatus === 'open'
                  ? '权威房间已连通'
                  : remoteRoom.connectionStatus === 'closed'
                    ? '连接已断开'
                    : remoteRoom.connectionStatus === 'error'
                      ? '连接异常'
                      : '正在同步连接'}
              </span>
              <span className="rounded-full border border-border-hairline bg-surface-parchment px-2 py-0.5 text-[11px] text-ink-secondary">
                {isHost ? '你是房主' : '已入房（等待房主开局）'}
              </span>
            </div>
            <div className="font-numeric-hud text-2xl tracking-[0.22em] text-primary-deep">
              {remoteRoom.roomCode}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AtlasButton
              type="button"
              variant="primary"
              onClick={() => {
                void handleCopyInviteLink();
              }}
              className="min-h-[44px] px-4 text-caption"
            >
              复制邀请链接
            </AtlasButton>
            <AtlasButton
              type="button"
              variant="secondary"
              onClick={() => {
                setCopyStatus(null);
                setStatusError(null);
                setJoinCodeInput('');
                clearInviteRoomQueryParam();
                disconnectRemoteRoom();
                setSavedSession(null);
              }}
              className="min-h-[44px] px-4 text-caption"
            >
              离开房间
            </AtlasButton>
          </div>
        </div>

        {copyStatus && (
          <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-caption text-success">
            {copyStatus}
          </p>
        )}
        {activeError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-caption text-danger">
            {activeError}
          </p>
        )}

        {/* 2–6 席位实时名单 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-label text-ink-primary">
              房间席位（<span className="font-numeric-badge">{snapshot.seats.length}/{MAX_ROOM_SEATS}</span>）
            </span>
            <span className="text-caption text-ink-muted">
              对称联机：全员同初始资源、同黑市限售、同规则引擎判定
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {snapshot.seats.map((seat) => {
              const isSelf = seat.playerId === remoteRoom.playerId;
              const isSeatHost = seat.seatId === snapshot.hostSeatId;
              return (
                <div
                  key={seat.seatId}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                    isSelf
                      ? 'border-primary bg-primary/12'
                      : 'border-border-hairline bg-surface-cloud'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <PlayerCrestIcon
                      playerId={seat.playerId}
                      playerOrder={seatPlayerOrder}
                      size={20}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-label text-ink-primary">
                          {seat.displayName}
                        </span>
                        {isSeatHost && (
                          <span className="shrink-0 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-ink-primary">
                            房主
                          </span>
                        )}
                        {isSelf && (
                          <span className="shrink-0 rounded bg-primary-deep px-1.5 py-0.5 text-[10px] font-semibold text-ink-inverse">
                            你
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-secondary">
                        {seat.isAi
                          ? `性格 AI · ${seat.aiProfileId ? AI_PROFILES[seat.aiProfileId].archetype : '补位'}`
                          : seat.autopilot
                            ? 'AI 托管中'
                            : seat.connected
                              ? '真人在线'
                              : '离线 / 重连中'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 房主可调 / 访客只读的对称联机规则 */}
        <div className="space-y-4 rounded-xl border border-border-hairline bg-surface-cloud/75 p-4">
          {/* 1. 空位 AI 补位 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label text-ink-primary">空位性格 AI 补位（总席位 2–6 人）</span>
              <span className="font-numeric-badge text-caption text-ink-secondary">
                真人 {humanCount} + AI {snapshot.config.aiFillProfiles.length} ={' '}
                {humanCount + snapshot.config.aiFillProfiles.length} 席
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {Array.from(
                { length: maxAiCount - minAiCount + 1 },
                (_, idx) => minAiCount + idx,
              ).map((count) => {
                const active = snapshot.config.aiFillProfiles.length === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={!isHost}
                    onClick={() => handleSelectAiFillCount(count)}
                    className={`atlas-focus-ring font-numeric-badge min-h-[44px] min-w-[52px] cursor-pointer rounded-lg border px-3 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                      active
                        ? 'border-border-bronze bg-primary text-ink-primary shadow-(--shadow-tile)'
                        : 'border-border-hairline bg-surface-parchment text-ink-secondary hover:bg-surface-parchment-alt'
                    }`}
                  >
                    补 {count} AI
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {AI_PROFILE_ORDER.map((profileId) => {
                const profile = AI_PROFILES[profileId];
                const checked = snapshot.config.aiFillProfiles.includes(profileId);
                return (
                  <button
                    key={profileId}
                    type="button"
                    disabled={!isHost}
                    aria-pressed={checked}
                    onClick={() => handleToggleAiProfile(profileId)}
                    className={`atlas-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-caption transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                      checked
                        ? 'border-border-bronze bg-surface-parchment font-semibold text-ink-primary'
                        : 'border-border-hairline bg-surface-cloud text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    <PlayerCrestIcon playerId={profileId} size={14} />
                    <span>{profile.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 胜利模式与现金目标 */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <span className="block text-label text-ink-primary">胜利模式</span>
              <div className="grid grid-cols-3 gap-2">
                {VICTORY_MODE_OPTIONS.map((opt) => {
                  const active = snapshot.config.victoryMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        pushConfigUpdate({ ...snapshot.config, victoryMode: opt.id })
                      }
                      className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                        active
                          ? 'border-border-bronze bg-primary text-ink-primary'
                          : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {snapshot.config.victoryMode === 'dual' && (
              <div className="space-y-2">
                <span className="block text-label text-ink-primary">净现金目标</span>
                <div className="grid grid-cols-3 gap-2">
                  {CASH_GOAL_PRESETS.map((goal) => {
                    const active = snapshot.config.cashGoal === goal;
                    return (
                      <button
                        key={goal}
                        type="button"
                        disabled={!isHost}
                        onClick={() =>
                          pushConfigUpdate({ ...snapshot.config, cashGoal: goal })
                        }
                        className={`atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-lg border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                          active
                            ? 'border-border-bronze bg-primary text-ink-primary'
                            : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                        }`}
                      >
                        {goal.toLocaleString('en-US')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 3. 经济压力 & 对称阶段悬赏 */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <span className="block text-label text-ink-primary">经济压力</span>
              <div className="grid grid-cols-2 gap-2">
                {PRESSURE_MODE_OPTIONS.map((opt) => {
                  const active = snapshot.config.pressureMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        pushConfigUpdate({ ...snapshot.config, pressureMode: opt.id })
                      }
                      className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                        active
                          ? 'border-border-bronze bg-primary text-ink-primary'
                          : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-label text-ink-primary">
                对称阶段悬赏（全员同步开放 / 关闭）
              </span>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: true, label: '全员开放 5 环悬赏' },
                  { value: false, label: '全员关闭悬赏' },
                ].map((opt) => {
                  const active = snapshot.config.bountiesEnabled === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        pushConfigUpdate({ ...snapshot.config, bountiesEnabled: opt.value })
                      }
                      className={`atlas-focus-ring min-h-[44px] cursor-pointer rounded-lg border px-2 text-caption font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                        active
                          ? 'border-border-bronze bg-primary text-ink-primary'
                          : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. 每回合倒计时（可选，默认不做超时限制，再次点击已选档位取消） */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label text-ink-primary">每回合倒计时（可选，超时自动 AI 托管）</span>
              {(snapshot.config.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC) > 0 && (
                <span className="font-numeric-badge text-caption text-ink-secondary tabular-nums">
                  当前 {snapshot.config.turnDurationSec} 秒
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {TURN_DURATION_PRESETS.map((sec) => {
                const currentSec = snapshot.config.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC;
                const active = currentSec === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    disabled={!isHost}
                    aria-pressed={active}
                    onClick={() =>
                      pushConfigUpdate({
                        ...snapshot.config,
                        turnDurationSec: active ? 0 : sec,
                      })
                    }
                    className={`atlas-focus-ring font-numeric-badge min-h-[44px] cursor-pointer rounded-lg border px-2 text-caption font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                      active
                        ? 'border-border-bronze bg-primary text-ink-primary'
                        : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                    }`}
                  >
                    {sec} 秒
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. 异形浮空航图（全员同步，同种子 100% 一致） */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-label text-ink-primary">异形浮空航图</span>
              <span className="text-caption text-ink-secondary">
                {
                  (
                    MAP_CATALOG.find(
                      (m) => m.id === (snapshot.config.mapId ?? DEFAULT_MAP_ID),
                    ) ?? MAP_CATALOG[0]!
                  ).name
                }
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MAP_CATALOG.map((mapEntry) => {
                const active = (snapshot.config.mapId ?? DEFAULT_MAP_ID) === mapEntry.id;
                return (
                  <button
                    key={mapEntry.id}
                    type="button"
                    disabled={!isHost}
                    onClick={() =>
                      pushConfigUpdate({
                        ...snapshot.config,
                        mapId: mapEntry.id,
                        mapSeed:
                          mapEntry.id === 'procedural'
                            ? normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED
                            : '',
                      })
                    }
                    className={`atlas-focus-ring flex min-h-[48px] cursor-pointer flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-75 ${
                      active
                        ? 'border-border-bronze bg-primary text-ink-primary'
                        : 'border-border-hairline bg-surface-parchment text-ink-secondary'
                    }`}
                  >
                    <span className="text-caption font-semibold">{mapEntry.name}</span>
                    <span className="text-[11px] opacity-80">{mapEntry.nodeCountLabel}</span>
                  </button>
                );
              })}
            </div>

            {(snapshot.config.mapId ?? DEFAULT_MAP_ID) === 'procedural' && (
              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                <input
                  type="text"
                  disabled={!isHost}
                  maxLength={MAX_MAP_SEED_LENGTH}
                  value={roomMapSeedInput}
                  onFocus={() => {
                    isEditingMapSeedRef.current = true;
                  }}
                  onChange={(ev) => setRoomMapSeedInput(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' && isHost) {
                      ev.preventDefault();
                      isEditingMapSeedRef.current = false;
                      const normalized =
                        normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED;
                      setRoomMapSeedInput(normalized);
                      if (normalized !== snapshot.config.mapSeed) {
                        pushConfigUpdate({
                          ...snapshot.config,
                          mapId: 'procedural',
                          mapSeed: normalized,
                        });
                      }
                    }
                  }}
                  onBlur={() => {
                    isEditingMapSeedRef.current = false;
                    if (!isHost) return;
                    const normalized =
                      normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED;
                    setRoomMapSeedInput(normalized);
                    if (normalized !== snapshot.config.mapSeed) {
                      pushConfigUpdate({
                        ...snapshot.config,
                        mapId: 'procedural',
                        mapSeed: normalized,
                      });
                    }
                  }}
                  placeholder="过程化地图种子"
                  aria-label="房间过程化地图种子"
                  className="atlas-focus-ring min-h-[44px] flex-1 rounded-lg border border-border-bronze bg-surface-parchment px-3 text-caption text-ink-primary disabled:opacity-75"
                />
                {isHost && (
                  <div className="flex gap-2">
                    <AtlasButton
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        const normalized =
                          normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED;
                        setRoomMapSeedInput(normalized);
                        pushConfigUpdate({
                          ...snapshot.config,
                          mapId: 'procedural',
                          mapSeed: normalized,
                        });
                      }}
                      className="min-h-[44px] px-3 text-caption"
                    >
                      应用种子
                    </AtlasButton>
                    <AtlasButton
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        seedRollCountRef.current += 1;
                        const nextSeed = createRandomMapSeedTag(
                          Date.now(),
                          seedRollCountRef.current,
                        );
                        setRoomMapSeedInput(nextSeed);
                        pushConfigUpdate({
                          ...snapshot.config,
                          mapId: 'procedural',
                          mapSeed: nextSeed,
                        });
                      }}
                      className="min-h-[44px] px-3 text-caption"
                    >
                      随机种子
                    </AtlasButton>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 底部发车控制 */}
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-border-hairline pt-4 sm:flex-row sm:items-center">
          <p className="text-caption text-ink-muted">
            {startValidation.valid
              ? `当前共 ${startValidation.totalPlayers} 席就绪，全部采用 multiplayer-symmetric 对称规则由权威服务端裁决`
              : startValidation.reason}
          </p>
          {isHost ? (
            <AtlasButton
              type="button"
              variant="primary"
              disabled={
                !startValidation.valid ||
                remoteRoom.connectionStatus !== 'open' ||
                startingGame
              }
              onClick={() => {
                if (startingGame) return;
                setStatusError(null);
                if ((snapshot.config.mapId ?? DEFAULT_MAP_ID) === 'procedural') {
                  isEditingMapSeedRef.current = false;
                  const normalized =
                    normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED;
                  setRoomMapSeedInput(normalized);
                  if (normalized !== snapshot.config.mapSeed) {
                    pushConfigUpdate({
                      ...snapshot.config,
                      mapId: 'procedural',
                      mapSeed: normalized,
                    });
                  }
                }
                const res = startRemoteRoomGame();
                if (!res.ok) {
                  setStatusError('开局指令发送失败，请检查网络连接');
                  return;
                }
                setStartingGame(true);
              }}
              className="min-h-[48px] px-8 text-title sm:w-auto"
            >
              {startingGame ? '正在开启航程…' : '开启联机航程'}
            </AtlasButton>
          ) : (
            <span className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border-hairline bg-surface-cloud px-5 text-caption font-semibold text-ink-secondary">
              等待房主点击「开启联机航程」…
            </span>
          )}
        </div>
      </div>
    );
  }

  const matchesInviteSession =
    savedSession !== null &&
    initialInviteCode !== null &&
    normalizeRoomCode(initialInviteCode) === savedSession.roomCode;

  return (
    <div className="space-y-5">
      {savedSession && (
        <div className="flex flex-col gap-3 rounded-xl border-2 border-primary bg-primary/12 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <AtlasIcon id="tile_portal" size={16} />
              <span className="text-label font-semibold text-ink-primary">
                {matchesInviteSession
                  ? `检测到你已在邀请房间 ${savedSession.roomCode} 中`
                  : `重连进行中的好友房间（${savedSession.roomCode}）`}
              </span>
            </div>
            <p className="text-caption text-ink-secondary">
              称谓：{savedSession.displayName} · 凭原席位令牌直接原位恢复，不覆盖单机存档
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AtlasButton
              type="button"
              variant="primary"
              disabled={busyAction !== null}
              onClick={() => {
                void handleReconnectSavedRoom(savedSession);
              }}
              className="min-h-[44px] px-4 text-caption"
            >
              {busyAction === 'reconnect' ? '正在重连…' : '原位重连'}
            </AtlasButton>
            <AtlasButton
              type="button"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => {
                clearRemoteSession();
                setSavedSession(null);
              }}
              className="min-h-[44px] px-3 text-caption"
            >
              放弃凭证
            </AtlasButton>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <label htmlFor="friend-room-name" className="block text-label text-ink-primary">
          你的联机称谓
        </label>
        <input
          id="friend-room-name"
          type="text"
          maxLength={MAX_ROOM_DISPLAY_NAME_LENGTH}
          value={displayName}
          onChange={(ev) => setDisplayName(ev.target.value)}
          placeholder="领主"
          className="atlas-focus-ring min-h-[44px] w-full rounded-lg border border-border-bronze bg-surface-cloud px-3.5 text-body text-ink-primary placeholder:text-ink-muted"
        />
      </div>

      {statusError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-caption text-danger">
          {statusError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border-bronze/80 bg-surface-cloud/85 p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-title text-ink-primary">
              <AtlasIcon id="relic_junction_compass" size={18} />
              <span>创建好友私密房间</span>
            </div>
            <p className="text-caption leading-relaxed text-ink-secondary">
              生成 6 位房间码与同源邀请链接，支持 2–6 人开黑及空位自动补性格 AI。
            </p>
          </div>
          <AtlasButton
            type="button"
            variant="primary"
            disabled={busyAction !== null}
            onClick={() => {
              void handleCreateRoom();
            }}
            className="min-h-[46px] w-full text-label"
          >
            {busyAction === 'create' ? '正在创建房间…' : '创建好友房间'}
          </AtlasButton>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border-bronze/80 bg-surface-cloud/85 p-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-title text-ink-primary">
              <AtlasIcon id="tile_portal" size={18} />
              <span>输入房间码加入</span>
            </div>
            <input
              ref={joinCodeInputRef}
              aria-label="6 位房间码"
              type="text"
              maxLength={8}
              value={joinCodeInput}
              onChange={(ev) => setJoinCodeInput(ev.target.value.toUpperCase())}
              placeholder="输入 6 位房间码，如 HK9W2M"
              className="atlas-focus-ring font-numeric-hud min-h-[44px] w-full rounded-lg border border-border-bronze bg-surface-parchment px-3.5 text-body uppercase tracking-[0.16em] text-ink-primary placeholder:tracking-normal placeholder:text-ink-muted"
            />
          </div>
          <AtlasButton
            type="button"
            variant="secondary"
            disabled={busyAction !== null}
            onClick={() => {
              void handleJoinRoom();
            }}
            className="min-h-[46px] w-full text-label"
          >
            {busyAction === 'join' ? '正在加入房间…' : '加入好友房间'}
          </AtlasButton>
        </div>
      </div>
    </div>
  );
}
