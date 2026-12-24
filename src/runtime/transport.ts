import type { PlayerId } from '../types/ids.ts';
import { err, type GameError, type Result } from '../types/result.ts';

/**
 * 基础指令信封（后续 Story 1.3+ 扩展为完整 GameCommand 判别联合）。
 */
export interface CommandEnvelope<TType extends string = string, TPayload = unknown> {
  readonly type: TType;
  readonly actorId: PlayerId;
  readonly clientSeq: number;
  readonly payload?: TPayload;
}

export interface TransportDispatchMeta {
  readonly command: CommandEnvelope;
  readonly accepted: boolean;
}

export type CommandListener = (meta: TransportDispatchMeta) => void;

/**
 * 会话传输层抽象（v1.0 LocalSessionTransport → Post-v1.0 E6 WebSocketSessionTransport）。
 */
export interface GameSessionTransport {
  readonly mode: 'local' | 'remote';
  dispatch(command: CommandEnvelope): Result<void, GameError>;
  subscribe(listener: CommandListener): () => void;
  dispose(): void;
}

export type LocalCommandHandler = (command: CommandEnvelope) => Result<void, GameError>;

/**
 * 本地会话传输实现骨架。
 * Story 1.3–1.6 将接入纯规则 executeCommand 与固定节奏 PlaybackController。
 */
export class LocalSessionTransport implements GameSessionTransport {
  readonly mode = 'local' as const;
  private readonly listeners = new Set<CommandListener>();
  private handler: LocalCommandHandler | null;

  constructor(handler: LocalCommandHandler | null = null) {
    this.handler = handler;
  }

  setHandler(handler: LocalCommandHandler | null): void {
    this.handler = handler;
  }

  dispatch(command: CommandEnvelope): Result<void, GameError> {
    if (!this.handler) {
      const error: GameError = {
        code: 'INVALID_COMMAND',
        messageKey: 'INVALID_COMMAND',
      };
      this.notify({ command, accepted: false });
      return err(error);
    }

    const result = this.handler(command);
    this.notify({ command, accepted: result.ok });
    return result;
  }

  subscribe(listener: CommandListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.listeners.clear();
    this.handler = null;
  }

  private notify(meta: TransportDispatchMeta): void {
    const snapshot = [...this.listeners];
    for (const listener of snapshot) {
      listener(meta);
    }
  }
}

export {
  WebSocketSessionTransport,
  buildSameOriginRoomWsUrl,
  DEFAULT_MAX_RECONNECT_ATTEMPTS,
  DEFAULT_RECONNECT_BASE_DELAY_MS,
  DEFAULT_RECONNECT_MAX_DELAY_MS,
  type RoomEmoteBroadcastPayload,
  type RoomTimerSyncMeta,
  type WebSocketConnectionStatus,
  type WebSocketLike,
  type WebSocketTransportHandlers,
  type WebSocketTransportOptions,
} from './webSocketTransport.ts';
