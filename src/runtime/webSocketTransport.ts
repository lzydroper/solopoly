import type { DomainEvent } from '../engine/events.ts';
import type { GameState } from '../engine/state.ts';
import type { PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type GameErrorCode, type Result } from '../types/result.ts';
import {
  ServerWsMessageSchema,
  type ClientWsMessage,
  type RoomConfig,
  type RoomLobbySnapshot,
} from './roomProtocol.ts';
import type { CommandEnvelope, CommandListener, GameSessionTransport, TransportDispatchMeta } from './transport.ts';

export type WebSocketConnectionStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void;
  removeEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: unknown) => void): void;
}

const WS_READY_OPEN = 1;

export interface WebSocketTransportHandlers {
  readonly onRoomSnapshot?: (snapshot: RoomLobbySnapshot, serverTimeMs: number) => void;
  readonly onGameSync?: (state: GameState, stateVersion: number, serverTimeMs: number) => void;
  readonly onGameEvents?: (
    actorId: PlayerId,
    clientSeq: number,
    events: readonly DomainEvent[],
    nextState: GameState,
    stateVersion: number,
    serverTimeMs: number,
  ) => void;
  readonly onCommandRejected?: (error: GameError, clientSeq?: number) => void;
  readonly onRoomError?: (code: string, message: string) => void;
  readonly onConnectionStateChange?: (status: WebSocketConnectionStatus) => void;
}

export interface WebSocketTransportOptions extends WebSocketTransportHandlers {
  readonly roomCode: string;
  readonly playerId: PlayerId;
  readonly sessionToken: string;
  readonly wsUrl?: string;
  readonly createWebSocket?: (url: string) => WebSocketLike;
}

export function buildSameOriginRoomWsUrl(roomCode: string, sessionToken: string): string {
  const path = `/ws/rooms/${encodeURIComponent(roomCode)}?token=${encodeURIComponent(sessionToken)}`;
  if (typeof window === 'undefined' || !window.location) {
    return path;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

export class WebSocketSessionTransport implements GameSessionTransport {
  readonly mode = 'remote' as const;
  private readonly roomCode: string;
  private readonly playerId: PlayerId;
  private readonly sessionToken: string;
  private readonly wsUrl: string;
  private readonly createWebSocket: (url: string) => WebSocketLike;
  private readonly handlers: WebSocketTransportHandlers;
  private readonly listeners = new Set<CommandListener>();
  private socket: WebSocketLike | null = null;
  private disposed = false;
  private status: WebSocketConnectionStatus = 'idle';

  private readonly handleOpen = (): void => {
    if (this.disposed) return;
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
      case 'ROOM_SNAPSHOT':
        this.handlers.onRoomSnapshot?.(msg.snapshot, msg.serverTimeMs);
        break;
      case 'GAME_SYNC':
        this.handlers.onGameSync?.(
          msg.state as unknown as GameState,
          msg.stateVersion,
          msg.serverTimeMs,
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
        );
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

  private readonly handleClose = (): void => {
    if (this.disposed) return;
    this.setStatus('closed');
  };

  private readonly handleError = (): void => {
    if (this.disposed) return;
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
  }

  getConnectionStatus(): WebSocketConnectionStatus {
    return this.status;
  }

  connect(): void {
    if (this.disposed || this.socket !== null) {
      return;
    }
    this.setStatus('connecting');
    const socket = this.createWebSocket(this.wsUrl);
    this.socket = socket;
    socket.addEventListener('open', this.handleOpen);
    socket.addEventListener('message', this.handleMessage);
    socket.addEventListener('close', this.handleClose);
    socket.addEventListener('error', this.handleError);
    if (socket.readyState === WS_READY_OPEN) {
      this.setStatus('open');
    }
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

  leaveRoom(): Result<void, GameError> {
    return this.sendClientMessage({
      type: 'ROOM_LEAVE',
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
    if (this.socket) {
      this.socket.removeEventListener('open', this.handleOpen);
      this.socket.removeEventListener('message', this.handleMessage);
      this.socket.removeEventListener('close', this.handleClose);
      this.socket.removeEventListener('error', this.handleError);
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
