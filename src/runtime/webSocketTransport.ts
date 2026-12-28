import type { DomainEvent } from '../engine/events.ts';
import type { GameState } from '../engine/state.ts';
import type { PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type GameErrorCode, type Result } from '../types/result.ts';
import {
  ServerWsMessageSchema,
  type ClientWsMessage,
  type RoomConfig,
  type RoomEmoteId,
  type RoomLobbySnapshot,
} from './roomProtocol.ts';
import type { CommandEnvelope, CommandListener, GameSessionTransport, TransportDispatchMeta } from './transport.ts';

export type WebSocketConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'open'
  | 'reconnecting'
  | 'closed'
  | 'error';

export interface WebSocketCloseEventLike {
  readonly code?: number;
  readonly reason?: string;
}

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void;
  removeEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void;
}

export interface RoomTimerSyncMeta {
  readonly turnDeadlineMs?: number | null;
  readonly timerOwnerId?: string | null;
  readonly turnDurationSec?: number;
  readonly isAutopilot?: boolean;
}

export interface RoomEmoteBroadcastPayload {
  readonly seatId: string;
  readonly playerId: PlayerId;
  readonly displayName: string;
  readonly nodeId?: string;
  readonly emoteId: RoomEmoteId;
  readonly serverTimeMs: number;
}

const WS_READY_OPEN = 1;
export const DEFAULT_RECONNECT_BASE_DELAY_MS = 500;
export const DEFAULT_RECONNECT_MAX_DELAY_MS = 8000;
export const DEFAULT_MAX_RECONNECT_ATTEMPTS = 6;
const PERMANENT_CLOSE_CODES = new Set([4001, 4003, 4004]);
const PERMANENT_CLOSE_REASONS = new Set(['leave', 'dispose', 'room_closed', 'unauthorized']);

export interface WebSocketTransportHandlers {
  readonly onRoomLeft?: (roomCode: string, seatId: string) => void;
  readonly onRoomSnapshot?: (snapshot: RoomLobbySnapshot, serverTimeMs: number) => void;
  readonly onGameSync?: (
    state: GameState,
    stateVersion: number,
    serverTimeMs: number,
    meta?: RoomTimerSyncMeta,
  ) => void;
  readonly onGameEvents?: (
    actorId: PlayerId,
    clientSeq: number,
    events: readonly DomainEvent[],
    nextState: GameState,
    stateVersion: number,
    serverTimeMs: number,
    meta?: RoomTimerSyncMeta,
  ) => void;
  readonly onCommandRejected?: (error: GameError, clientSeq?: number) => void;
  readonly onRoomError?: (code: string, message: string) => void;
  readonly onEmoteBroadcast?: (payload: RoomEmoteBroadcastPayload) => void;
  readonly onConnectionStateChange?: (status: WebSocketConnectionStatus) => void;
  readonly onReconnectAttempt?: (attempt: number, maxAttempts: number, delayMs: number) => void;
}

export interface WebSocketTransportOptions extends WebSocketTransportHandlers {
  readonly roomCode: string;
  readonly playerId: PlayerId;
  readonly sessionToken: string;
  readonly wsUrl?: string;
  readonly createWebSocket?: (url: string) => WebSocketLike;
  readonly maxReconnectAttempts?: number;
  readonly baseReconnectDelayMs?: number;
  readonly maxReconnectDelayMs?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
  readonly scheduleTimeout?: (fn: () => void, delayMs: number) => unknown;
  readonly clearScheduledTimeout?: (handle: unknown) => void;
}

export function buildSameOriginRoomWsUrl(roomCode: string, sessionToken: string): string {
  const path = `/ws/rooms/${encodeURIComponent(roomCode)}?token=${encodeURIComponent(sessionToken)}`;
  if (typeof window === 'undefined' || !window.location) {
    return path;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

function isPermanentClose(ev: unknown): boolean {
  if (typeof ev !== 'object' || ev === null) {
    return false;
  }
  const closeEv = ev as WebSocketCloseEventLike;
  if (typeof closeEv.code === 'number' && PERMANENT_CLOSE_CODES.has(closeEv.code)) {
    return true;
  }
  if (closeEv.code === 1000 && typeof closeEv.reason === 'string') {
    return PERMANENT_CLOSE_REASONS.has(closeEv.reason);
  }
  return false;
}

export class WebSocketSessionTransport implements GameSessionTransport {
  readonly mode = 'remote' as const;
  private readonly roomCode: string;
  private readonly playerId: PlayerId;
  private readonly sessionToken: string;
  private readonly wsUrl: string;
  private readonly createWebSocket: (url: string) => WebSocketLike;
  private readonly handlers: WebSocketTransportHandlers;
  private readonly maxReconnectAttempts: number;
  private readonly baseReconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly jitterRatio: number;
  private readonly randomFn: () => number;
  private readonly scheduleTimeoutFn: (fn: () => void, delayMs: number) => unknown;
  private readonly clearTimeoutFn: (handle: unknown) => void;
  private readonly listeners = new Set<CommandListener>();
  private socket: WebSocketLike | null = null;
  private disposed = false;
  private status: WebSocketConnectionStatus = 'idle';
  private reconnectAttempts = 0;
  private reconnectTimer: unknown = null;

  private readonly handleOpen = (): void => {
    if (this.disposed) return;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.setStatus('open');
  };

  private readonly handleMessage = (ev: unknown): void => {
    if (this.disposed) return;
    const rawData =
      typeof ev === 'object' && ev !== null && 'data' in ev
        ? (ev as { data?: unknown }).data
        : undefined;
    if (typeof rawData !== 'string') {
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawData);
    } catch {
      this.handlers.onRoomError?.('INVALID_PAYLOAD', '服务端消息 JSON 解析失败');
      return;
    }

    const parsed = ServerWsMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.handlers.onRoomError?.('INVALID_PAYLOAD', '服务端消息格式校验失败');
      return;
    }

    const msg = parsed.data;
    switch (msg.type) {
      case 'ROOM_LEFT':
        this.handlers.onRoomLeft?.(msg.roomCode, msg.seatId);
        break;
      case 'ROOM_SNAPSHOT':
        this.handlers.onRoomSnapshot?.(msg.snapshot, msg.serverTimeMs);
        break;
      case 'GAME_SYNC':
        this.handlers.onGameSync?.(
          msg.state as unknown as GameState,
          msg.stateVersion,
          msg.serverTimeMs,
          {
            turnDeadlineMs: msg.turnDeadlineMs,
            timerOwnerId: msg.timerOwnerId,
            turnDurationSec: msg.turnDurationSec,
          },
        );
        break;
      case 'GAME_EVENTS':
        this.handlers.onGameEvents?.(
          msg.actorId,
          msg.clientSeq,
          msg.events as unknown as readonly DomainEvent[],
          msg.nextState as unknown as GameState,
          msg.stateVersion,
          msg.serverTimeMs,
          {
            turnDeadlineMs: msg.turnDeadlineMs,
            timerOwnerId: msg.timerOwnerId,
            turnDurationSec: msg.turnDurationSec,
            isAutopilot: msg.isAutopilot,
          },
        );
        break;
      case 'ROOM_EMOTE_BROADCAST':
        this.handlers.onEmoteBroadcast?.({
          seatId: msg.seatId,
          playerId: msg.playerId,
          displayName: msg.displayName,
          emoteId: msg.emoteId,
          ...(msg.nodeId ? { nodeId: msg.nodeId } : {}),
          serverTimeMs: msg.serverTimeMs,
        });
        break;
      case 'COMMAND_REJECTED': {
        const gameErr: GameError = {
          code: msg.error.code as GameErrorCode,
          messageKey: msg.error.messageKey,
          params: msg.error.params,
        };
        this.handlers.onCommandRejected?.(gameErr, msg.clientSeq);
        break;
      }
      case 'ROOM_ERROR':
        this.handlers.onRoomError?.(msg.code, msg.message);
        break;
    }
  };

  private readonly handleClose = (ev: unknown): void => {
    if (this.disposed) return;
    this.detachSocketListeners(this.socket);
    this.socket = null;
    if (isPermanentClose(ev)) {
      this.clearReconnectTimer();
      this.setStatus('closed');
      return;
    }
    this.scheduleReconnect();
  };

  private readonly handleError = (): void => {
    if (this.disposed) return;
    if (this.status === 'reconnecting' || this.reconnectAttempts > 0) {
      return;
    }
    this.setStatus('error');
    this.handlers.onRoomError?.('WS_ERROR', '联机房间连接异常');
  };

  constructor(options: WebSocketTransportOptions) {
    this.roomCode = options.roomCode;
    this.playerId = options.playerId;
    this.sessionToken = options.sessionToken;
    this.wsUrl =
      options.wsUrl ?? buildSameOriginRoomWsUrl(this.roomCode, this.sessionToken);
    this.createWebSocket =
      options.createWebSocket ??
      ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    this.handlers = options;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;
    this.baseReconnectDelayMs = options.baseReconnectDelayMs ?? DEFAULT_RECONNECT_BASE_DELAY_MS;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? DEFAULT_RECONNECT_MAX_DELAY_MS;
    this.jitterRatio = options.jitterRatio ?? 0.2;
    this.randomFn = options.random ?? (() => Math.random());
    this.scheduleTimeoutFn =
      options.scheduleTimeout ?? ((fn, delayMs) => setTimeout(fn, delayMs));
    this.clearTimeoutFn =
      options.clearScheduledTimeout ??
      ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  getConnectionStatus(): WebSocketConnectionStatus {
    return this.status;
  }

  getReconnectAttempts(): number {
    return this.reconnectAttempts;
  }

  getMaxReconnectAttempts(): number {
    return this.maxReconnectAttempts;
  }

  connect(): void {
    if (this.disposed || this.socket !== null) {
      return;
    }
    this.openSocket();
  }

  reconnectNow(): void {
    if (this.disposed) {
      return;
    }
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    if (this.socket) {
      const stale = this.socket;
      this.detachSocketListeners(stale);
      this.socket = null;
      try {
        stale.close(1000, 'manual_reconnect');
      } catch {
        // Ignore stale socket close errors
      }
    }
    this.openSocket();
  }

  sendClientMessage(message: ClientWsMessage): Result<void, GameError> {
    if (this.disposed || !this.socket || this.socket.readyState !== WS_READY_OPEN) {
      return err({
        code: 'INVALID_PHASE',
        messageKey: 'INVALID_PHASE',
      });
    }
    try {
      this.socket.send(JSON.stringify(message));
      return ok(undefined);
    } catch {
      return err({
        code: 'INVALID_COMMAND',
        messageKey: 'INVALID_COMMAND',
      });
    }
  }

  updateRoomConfig(config: RoomConfig): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_UPDATE_CONFIG',
      sessionToken: this.sessionToken,
      config,
    });
  }

  startRoomGame(): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_START_GAME',
      sessionToken: this.sessionToken,
    });
  }

  resumeManualControl(): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_RESUME_MANUAL',
      sessionToken: this.sessionToken,
    });
  }

  sendEmote(emoteId: RoomEmoteId, nodeId?: string): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_EMOTE',
      sessionToken: this.sessionToken,
      emoteId,
      ...(nodeId ? { nodeId } : {}),
    });
  }

  leaveRoom(waitingOnly = false): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_LEAVE',
      waitingOnly,
      sessionToken: this.sessionToken,
    });
  }

  dispatch(command: CommandEnvelope): Result<void, GameError> {
    if (command.actorId !== this.playerId) {
      const error: GameError = {
        code: 'INVALID_ACTOR',
        messageKey: 'INVALID_ACTOR',
      };
      this.notify({ command, accepted: false });
      return err(error);
    }

    const res = this.sendClientMessage({
      type: 'GAME_COMMAND',
      sessionToken: this.sessionToken,
      command: command as Extract<ClientWsMessage, { type: 'GAME_COMMAND' }>['command'],
    });
    this.notify({ command, accepted: res.ok });
    return res;
  }

  subscribe(listener: CommandListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearReconnectTimer();
    if (this.socket) {
      this.detachSocketListeners(this.socket);
      try {
        this.socket.close(1000, 'dispose');
      } catch {
        // Ignore already-closed socket errors on teardown.
      }
      this.socket = null;
    }
    this.listeners.clear();
    this.setStatus('closed');
  }

  private openSocket(): void {
    if (this.disposed) return;
    if (this.reconnectAttempts === 0) {
      this.setStatus('connecting');
    }
    const socket = this.createWebSocket(this.wsUrl);
    this.socket = socket;
    socket.addEventListener('open', this.handleOpen);
    socket.addEventListener('message', this.handleMessage);
    socket.addEventListener('close', this.handleClose);
    socket.addEventListener('error', this.handleError);
    if (socket.readyState === WS_READY_OPEN) {
      this.clearReconnectTimer();
      this.reconnectAttempts = 0;
      this.setStatus('open');
    }
  }

  private detachSocketListeners(socket: WebSocketLike | null): void {
    if (!socket) return;
    socket.removeEventListener('open', this.handleOpen);
    socket.removeEventListener('message', this.handleMessage);
    socket.removeEventListener('close', this.handleClose);
    socket.removeEventListener('error', this.handleError);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      this.clearTimeoutFn(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.clearReconnectTimer();
      this.setStatus('closed');
      return;
    }
    this.reconnectAttempts += 1;
    const attempt = this.reconnectAttempts;
    const rawDelay = Math.min(
      this.maxReconnectDelayMs,
      this.baseReconnectDelayMs * 2 ** (attempt - 1),
    );
    const jitterSpan = rawDelay * Math.max(0, this.jitterRatio);
    const offset = (this.randomFn() * 2 - 1) * jitterSpan;
    const delayMs = Math.max(50, Math.round(rawDelay + offset));

    this.setStatus('reconnecting');
    this.handlers.onReconnectAttempt?.(attempt, this.maxReconnectAttempts, delayMs);
    this.clearReconnectTimer();
    this.reconnectTimer = this.scheduleTimeoutFn(() => {
      this.reconnectTimer = null;
      if (!this.disposed && this.socket === null) {
        this.openSocket();
      }
    }, delayMs);
  }

  private setStatus(next: WebSocketConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    this.handlers.onConnectionStateChange?.(next);
  }

  private notify(meta: TransportDispatchMeta): void {
    const snapshot = [...this.listeners];
    for (const listener of snapshot) {
      listener(meta);
    }
  }
}
