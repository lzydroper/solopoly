export type GameErrorCode =
  | 'INVALID_PHASE'
  | 'INVALID_ACTOR'
  | 'INVALID_COMMAND'
  | 'INSUFFICIENT_CASH'
  | 'INSUFFICIENT_TIMBER'
  | 'INSUFFICIENT_CRYSTAL'
  | 'REMOTE_UPGRADE_EXHAUSTED'
  | 'INVENTORY_FULL'
  | 'INVALID_TARGET_NODE'
  | 'FACILITY_ON_COOLDOWN'
  | 'NO_PENDING_INTERACTION'
  | 'STORAGE_UNAVAILABLE'
  | 'SAVE_CORRUPTED';

export interface GameError {
  readonly code: GameErrorCode;
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export type Result<T, E = GameError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E = GameError>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(result: Result<T, E>): result is { readonly ok: true; readonly value: T } {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is { readonly ok: false; readonly error: E } {
  return !result.ok;
}
