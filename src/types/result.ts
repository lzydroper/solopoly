export type GameErrorCode =
  | 'INVALID_PHASE'
  | 'INVALID_ACTOR'
  | 'INVALID_COMMAND'
  | 'INSUFFICIENT_CASH'
  | 'INSUFFICIENT_TIMBER'
  | 'INSUFFICIENT_CRYSTAL'
  | 'REMOTE_UPGRADE_EXHAUSTED'
  | 'REMOTE_EVOLUTION_REQUIRES_BLUEPRINT'
  | 'INVENTORY_FULL'
  | 'MARKET_SELL_LIMIT_REACHED'
  | 'ITEM_NOT_OWNED'
  | 'ITEM_ALREADY_ACTIVE'
  | 'SHIELD_MAX_STACKED'
  | 'BARRICADE_ALREADY_EXISTS'
  | 'ROBOT_ALREADY_EXISTS'
  | 'NOT_BRIDGE_HEAD'
  | 'NO_VALID_TARGET'
  | 'PASSIVE_ITEM_AUTO_APPLIED'
  | 'TERRAFORM_INVALID_NODE'
  | 'TALENT_ALREADY_UNLOCKED'
  | 'TALENT_PREREQUISITE_MISSING'
  | 'INSUFFICIENT_RELICS'
  | 'PROPERTY_MAX_LEVEL'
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
