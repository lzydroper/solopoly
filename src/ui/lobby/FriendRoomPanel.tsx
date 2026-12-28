import { VOYAGE_NAMES } from '../../config/voyage.ts';
import { VoyageRules } from './VoyageRules.tsx';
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
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';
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
  const leaveWaitingRoom = useGameStore((s) => s.leaveWaitingRoom);
  const disconnectRemoteRoom = useGameStore((s) => s.disconnectRemoteRoom);
  const reconnectNow = useGameStore((s) => s.reconnectRemoteRoomNow);

  const [displayName, setDisplayName] = useState(() =>
    resolvePreferredPlayerName(gamePersistence, MAX_ROOM_DISPLAY_NAME_LENGTH),
  );
  const [joinCodeInput, setJoinCodeInput] = useState(initialInviteCode ?? '');
  const [savedSession, setSavedSession] = useState<RemoteSessionRecord | null>(() =>
    loadRemoteSession(),
  );
  const [busyAction, setBusyAction] = useState<'create' | 'join' | 'reconnect' | null>(null);
  const [startingGame, setStartingGame] = useState(false);
  const [roomRulesExpanded, setRoomRulesExpanded] = useState(false);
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
      setStatusError('无法连接房间服务，请确认服务在线后重试');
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
    const existing = loadRemoteSession();
    if (existing?.roomCode === code) {
      await handleReconnectSavedRoom(existing);
      return;
    }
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
          displayName: normalizeRoomDisplayName(displayName),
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
            ? String((json as { message?: unknown }).message ?? '重连房间失败')
            : '重连房间失败';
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
      setStatusError('重连房间失败，请检查网络连接后重试');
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
    const current = snapshot.config.aiFillProfiles;
    let nextProfiles: AiProfileId[];
    if (clamped <= current.length) {
      nextProfiles = current.slice(0, clamped);
    } else {
      const additions = AI_PROFILE_ORDER.filter((id) => !current.includes(id)).slice(
        0,
        clamped - current.length,
      );
      nextProfiles = [...current, ...additions];
    }
    pushConfigUpdate({
      ...snapshot.config,
      aiFillProfiles: nextProfiles,
    });
  };

  if (remoteRoom && snapshot) {
    const startValidation = buildFriendRoomStartValidation(
      humanCount,
      snapshot.config.aiFillProfiles.length,
    );
    const activeError = remoteRoom.lastRoomError ?? statusError;
    const victoryShort =
      snapshot.config.victoryMode === 'dual'
        ? `胜利 ${Math.round(snapshot.config.cashGoal / 1000)}k`
        : snapshot.config.victoryMode === 'elimination'
          ? '淘汰胜利'
          : '无尽模式';
    const pressureShort = snapshot.config.pressureMode === 'standard' ? '标准' : '舒缓';
    const bountyShort = snapshot.config.bountiesEnabled ? '悬赏开' : '悬赏关';
    const timerSec = snapshot.config.turnDurationSec ?? DEFAULT_TURN_DURATION_SEC;
    const timerShort = timerSec > 0 ? `${timerSec}秒` : '不限时';
    const mode = snapshot.config.voyage;
    const voyageShort = mode && mode !== 'classic' ? VOYAGE_NAMES[mode] + ' · ' : '';
    const roomRulesSummary = `${voyageShort}${victoryShort} · ${pressureShort} · ${bountyShort} · ${timerShort}`;

    return (
      <div className="space-y-3.5">
        {/* 顶部紧凑房号栏：等宽房间码 + 复制链接 + 离开 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/65 bg-surface-cloud/90 px-3.5 py-2.5 ring-1 ring-primary/20">
          <div className="flex items-center gap-3">
            <span
              title={
                remoteRoom.connectionStatus === 'open'
                  ? '已连接房间'
                  : remoteRoom.connectionStatus === 'closed'
                    ? '连接已断开'
                    : remoteRoom.connectionStatus === 'error'
                      ? '连接异常'
                      : '正在连接'
              }
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                remoteRoom.connectionStatus === 'open'
                  ? 'bg-success'
                  : remoteRoom.connectionStatus === 'closed' ||
                      remoteRoom.connectionStatus === 'error'
                    ? 'bg-danger'
                    : 'bg-warning'
              }`}
            />
            <span className="font-numeric-hud text-xl tracking-[0.2em] text-primary-deep">
              {remoteRoom.roomCode}
            </span>
            <span className="text-caption text-ink-secondary">
              {isHost ? '房主' : '等待房主开局'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <AtlasButton
              type="button"
              variant="primary"
              onClick={() => {
                void handleCopyInviteLink();
              }}
              className="min-h-[38px] px-3.5 text-caption"
            >
              复制链接
            </AtlasButton>
            <AtlasButton
              type="button"
              variant="secondary"
              onClick={() => {
                setCopyStatus(null);
                setStatusError(null);
                if (remoteRoom.connectionStatus !== 'open' || snapshot.phase === 'CLOSED') {
                  disconnectRemoteRoom();
                  clearInviteRoomQueryParam();
                } else if (leaveWaitingRoom()) {
                  setJoinCodeInput('');
                  clearInviteRoomQueryParam();
                }
              }}
              className="min-h-[38px] px-3 text-caption"
            >
              {remoteRoom.connectionStatus !== 'open' && snapshot.phase !== 'CLOSED' ? '暂离' : '离开'}
            </AtlasButton>
            {remoteRoom.connectionStatus !== 'open' && snapshot.phase !== 'CLOSED' && (
              <AtlasButton type="button" variant="secondary" onClick={reconnectNow}>
                重连
              </AtlasButton>
            )}
          </div>
        </div>

        {copyStatus && (
          <p role="status" className="rounded-lg bg-success-soft px-3 py-1.5 text-caption text-success">
            {copyStatus}
          </p>
        )}
        {activeError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-1.5 text-caption text-danger">
            {activeError}
          </p>
        )}

        {/* 6 席位紧凑网格（每席单行 ~46px） */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-caption text-ink-secondary">
            <span className="text-label text-ink-primary">
              房间席位 <span className="font-numeric">{snapshot.seats.length}/{MAX_ROOM_SEATS}</span>
            </span>
            <span>全员规则一致</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {snapshot.seats.map((seat) => {
              const isSelf = seat.playerId === remoteRoom.playerId;
              const isSeatHost = seat.seatId === snapshot.hostSeatId;
              const statusText = seat.isAi
                ? 'AI'
                : seat.autopilot
                  ? '托管'
                  : seat.connected
                    ? '在线'
                    : '离线';
              return (
                <div
                  key={seat.seatId}
                  className={`flex h-[46px] items-center justify-between gap-1.5 rounded-xl border px-2.5 ${
                    isSelf
                      ? 'border-primary/75 bg-primary/12'
                      : 'border-border-hairline bg-surface-cloud'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PlayerCrestIcon
                      playerId={seat.playerId}
                      playerOrder={seatPlayerOrder}
                      size={18}
                    />
                    <span className="truncate text-caption font-semibold text-ink-primary">
                      {seat.displayName}
                    </span>
                    {isSeatHost && (
                      <span className="shrink-0 rounded bg-primary px-1 py-0.5 text-[10px] font-semibold leading-none text-ink-primary">
                        房主
                      </span>
                    )}
                    {isSelf && (
                      <span className="shrink-0 rounded bg-primary-deep px-1 py-0.5 text-[10px] font-semibold leading-none text-ink-inverse">
                        你
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-muted">{statusText}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 默认直显：地图选择（紧凑 4 格） + 补位 AI 人数 */}
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <span className="block text-label text-ink-primary">选择地图</span>
            <div
              role="radiogroup"
              aria-label="选择房间地图"
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {MAP_CATALOG.map((mapEntry) => {
                const active = (snapshot.config.mapId ?? DEFAULT_MAP_ID) === mapEntry.id;
                return (
                  <button
                    key={mapEntry.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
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
                    className={`atlas-focus-ring flex min-h-[52px] cursor-pointer flex-col items-start justify-center rounded-xl border px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                      active
                        ? 'border-primary/80 bg-surface-cloud ring-2 ring-primary/35 shadow-(--shadow-tile)'
                        : 'border-border-hairline bg-surface-cloud/70 text-ink-secondary hover:bg-surface-parchment-alt'
                    }`}
                  >
                    <span className="truncate text-caption font-semibold text-ink-primary">
                      {mapEntry.name}
                    </span>
                    <span className="font-numeric text-[11px] text-ink-muted">
                      {mapEntry.nodeCountLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {(snapshot.config.mapId ?? DEFAULT_MAP_ID) === 'procedural' && (
              <div className="flex flex-col gap-2 rounded-xl border border-border-hairline bg-surface-cloud/75 p-2 sm:flex-row sm:items-center">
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
                  placeholder="地图种子"
                  aria-label="房间地图种子"
                  className="atlas-focus-ring min-h-[38px] flex-1 rounded-lg border border-border-bronze/75 bg-surface-parchment px-3 text-caption text-ink-primary disabled:opacity-45"
                />
                {isHost && (
                  <div className="flex gap-1.5">
                    <AtlasButton
                      type="button"
                      variant="secondary"
                      onPointerDown={(ev) => ev.preventDefault()}
                      onClick={() => {
                        isEditingMapSeedRef.current = false;
                        const normalized =
                          normalizeMapSeed(roomMapSeedInput) || DEFAULT_PROCEDURAL_MAP_SEED;
                        setRoomMapSeedInput(normalized);
                        pushConfigUpdate({
                          ...snapshot.config,
                          mapId: 'procedural',
                          mapSeed: normalized,
                        });
                      }}
                      className="min-h-[38px] px-3 text-caption"
                    >
                      应用
                    </AtlasButton>
                    <AtlasButton
                      type="button"
                      variant="secondary"
                      onPointerDown={(ev) => ev.preventDefault()}
                      onClick={() => {
                        isEditingMapSeedRef.current = false;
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
                      className="min-h-[38px] px-3 text-caption"
                    >
                      随机种子
                    </AtlasButton>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-label text-ink-primary">补位 AI</span>
            <SegmentedControl
              ariaLabel="补位 AI 人数"
              role="radiogroup"
              size="sm"
              disabled={!isHost}
              value={String(snapshot.config.aiFillProfiles.length)}
              onChange={(val) => handleSelectAiFillCount(Number(val))}
              options={Array.from(
                { length: maxAiCount - minAiCount + 1 },
                (_, idx) => minAiCount + idx,
              ).map((count) => ({
                value: String(count),
                label: `${count} 位`,
              }))}
            />
          </div>
        </div>

        {/* 折叠式「自定义房间规则」条 */}
        <div className="rounded-xl border border-border-hairline/85 bg-surface-cloud/65">
          <button
            type="button"
            aria-expanded={roomRulesExpanded}
            onClick={() => setRoomRulesExpanded((prev) => !prev)}
            className="atlas-focus-ring flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-left transition-colors hover:bg-surface-parchment-alt/55"
          >
            <span className="shrink-0 text-label text-ink-primary">自定义房间规则</span>
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-numeric truncate text-caption text-ink-secondary">
                {roomRulesSummary}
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
                  roomRulesExpanded ? 'rotate-180' : ''
                }`}
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </div>
          </button>

          {roomRulesExpanded && (
            <div className="space-y-3 border-t border-border-hairline/70 px-3.5 py-3">
              {/* 补位 AI 性格 */}
              <div className="space-y-1.5">
                <span className="block text-caption font-semibold text-ink-secondary">
                  补位 AI 性格
                </span>
                <div className="flex flex-wrap gap-1.5">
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
                        className={`atlas-focus-ring inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-caption transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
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

              {/* 胜利模式 & 金币目标 */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-caption font-semibold text-ink-secondary">
                    胜利模式
                  </span>
                  <SegmentedControl
                    ariaLabel="胜利模式"
                    role="radiogroup"
                    size="sm"
                    fullWidth
                    disabled={!isHost}
                    value={snapshot.config.victoryMode}
                    onChange={(mode) =>
                      pushConfigUpdate({ ...snapshot.config, victoryMode: mode })
                    }
                    options={VICTORY_MODE_OPTIONS.map((opt) => ({
                      value: opt.id,
                      label: opt.label,
                    }))}
                  />
                </div>

                {snapshot.config.victoryMode === 'dual' && (
                  <div className="space-y-1.5">
                    <span className="block text-caption font-semibold text-ink-secondary">
                      金币目标
                    </span>
                    <SegmentedControl
                      ariaLabel="金币目标"
                      role="radiogroup"
                      size="sm"
                      fullWidth
                      disabled={!isHost}
                      value={String(snapshot.config.cashGoal)}
                      onChange={(val) =>
                        pushConfigUpdate({
                          ...snapshot.config,
                          cashGoal: Number(val) as (typeof CASH_GOAL_PRESETS)[number],
                        })
                      }
                      options={CASH_GOAL_PRESETS.map((goal) => ({
                        value: String(goal),
                        label: goal.toLocaleString('en-US'),
                      }))}
                    />
                  </div>
                )}
              </div>

              <VoyageRules disabled={!isHost} value={snapshot.config.voyage}
                onChange={voyage => pushConfigUpdate({ ...snapshot.config, voyage })} />
              {/* 经济压力 & 5 环悬赏 */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-caption font-semibold text-ink-secondary">
                    经济压力
                  </span>
                  <SegmentedControl
                    ariaLabel="经济压力"
                    role="radiogroup"
                    size="sm"
                    fullWidth
                    disabled={!isHost}
                    value={snapshot.config.pressureMode}
                    onChange={(mode) =>
                      pushConfigUpdate({ ...snapshot.config, pressureMode: mode })
                    }
                    options={PRESSURE_MODE_OPTIONS.map((opt) => ({
                      value: opt.id,
                      label: opt.label,
                    }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-caption font-semibold text-ink-secondary">
                    5 环悬赏
                  </span>
                  <SegmentedControl
                    ariaLabel="5 环悬赏"
                    role="radiogroup"
                    size="sm"
                    fullWidth
                    disabled={!isHost}
                    value={snapshot.config.bountiesEnabled ? 'on' : 'off'}
                    onChange={(val) =>
                      pushConfigUpdate({ ...snapshot.config, bountiesEnabled: val === 'on' })
                    }
                    options={[
                      { value: 'on', label: '开启' },
                      { value: 'off', label: '关闭' },
                    ]}
                  />
                </div>
              </div>

              {/* 回合倒计时 */}
              <div className="space-y-1.5">
                <span className="block text-caption font-semibold text-ink-secondary">
                  回合倒计时
                </span>
                <SegmentedControl
                  ariaLabel="回合倒计时"
                  role="radiogroup"
                  size="sm"
                  fullWidth
                  disabled={!isHost}
                  value={String(timerSec)}
                  onChange={(val) =>
                    pushConfigUpdate({
                      ...snapshot.config,
                      turnDurationSec: Number(val),
                    })
                  }
                  options={[
                    { value: '0', label: '不限时' },
                    ...TURN_DURATION_PRESETS.map((sec) => ({
                      value: String(sec),
                      label: `${sec} 秒`,
                    })),
                  ]}
                />
              </div>
            </div>
          )}
        </div>

        {/* 底部主行动区 */}
        <div className="flex flex-col items-stretch justify-between gap-2.5 border-t border-border-hairline/70 pt-3 sm:flex-row sm:items-center">
          <p className="text-caption text-ink-muted">
            {startValidation.valid
              ? `${startValidation.totalPlayers} 席已就绪`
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
              className="min-h-[46px] px-8 text-title sm:w-auto"
            >
              {startingGame ? '正在开始…' : '开始联机'}
            </AtlasButton>
          ) : (
            <span className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-border-hairline bg-surface-cloud px-5 text-caption font-semibold text-ink-secondary">
              等待房主开始…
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
    <div className="space-y-4">
      {savedSession && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-primary/70 bg-primary/10 px-3.5 py-2.5 ring-1 ring-primary/20 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2 text-caption">
            <AtlasIcon id="tile_portal" size={16} className="shrink-0" />
            <span className="truncate font-semibold text-ink-primary">
              {matchesInviteSession
                ? `已在房间 ${savedSession.roomCode} 中`
                : `回到上次房间 ${savedSession.roomCode}`}
            </span>
            <span className="hidden text-ink-secondary sm:inline">
              · {savedSession.displayName}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AtlasButton
              type="button"
              variant="primary"
              disabled={busyAction !== null}
              onClick={() => {
                void handleReconnectSavedRoom(savedSession);
              }}
              className="min-h-[38px] px-3.5 text-caption"
            >
              {busyAction === 'reconnect' ? '重连中…' : '回到房间'}
            </AtlasButton>
            <AtlasButton
              type="button"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => {
                clearRemoteSession();
                setSavedSession(null);
              }}
              className="min-h-[38px] px-3 text-caption"
            >
              忽略
            </AtlasButton>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
        <label htmlFor="friend-room-name" className="shrink-0 text-label text-ink-primary">
          昵称
        </label>
        <input
          id="friend-room-name"
          type="text"
          maxLength={MAX_ROOM_DISPLAY_NAME_LENGTH}
          value={displayName}
          onChange={(ev) => setDisplayName(ev.target.value)}
          placeholder="领主"
          className="atlas-focus-ring min-h-[42px] flex-1 rounded-lg border border-border-bronze/80 bg-surface-cloud px-3 text-body text-ink-primary placeholder:text-ink-muted"
        />
      </div>

      {statusError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-caption text-danger">
          {statusError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border-hairline bg-surface-cloud/85 p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-title text-ink-primary">
              <AtlasIcon id="relic_junction_compass" size={18} />
              <span>创建房间</span>
            </div>
            <p className="text-caption leading-relaxed text-ink-secondary">
              生成房间码与邀请链接，支持 2–6 人联机及 AI 补位。
            </p>
          </div>
          <AtlasButton
            type="button"
            variant="primary"
            disabled={busyAction !== null}
            onClick={() => {
              void handleCreateRoom();
            }}
            className="min-h-[44px] w-full text-label"
          >
            {busyAction === 'create' ? '正在创建…' : '创建好友房间'}
          </AtlasButton>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border-hairline bg-surface-cloud/85 p-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-title text-ink-primary">
              <AtlasIcon id="tile_portal" size={18} />
              <span>加入房间</span>
            </div>
            <input
              ref={joinCodeInputRef}
              aria-label="6 位房间码"
              type="text"
              maxLength={8}
              value={joinCodeInput}
              onChange={(ev) => setJoinCodeInput(ev.target.value.toUpperCase())}
              placeholder="输入 6 位房间码，如 HK9W2M"
              className="atlas-focus-ring font-numeric min-h-[42px] w-full rounded-lg border border-border-bronze/80 bg-surface-parchment px-3 text-body font-semibold uppercase tracking-[0.16em] text-ink-primary placeholder:font-normal placeholder:tracking-normal placeholder:text-ink-muted"
            />
          </div>
          <AtlasButton
            type="button"
            variant="secondary"
            disabled={busyAction !== null}
            onClick={() => {
              void handleJoinRoom();
            }}
            className="min-h-[44px] w-full text-label"
          >
            {busyAction === 'join' ? '正在加入…' : '加入好友房间'}
          </AtlasButton>
        </div>
      </div>
    </div>
  );
}
