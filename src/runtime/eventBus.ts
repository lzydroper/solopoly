import type { AtlasIconId } from '../types/icons.ts';
import type { DomainEvent } from '../engine/events.ts';
import type { NodeId, SfxId } from '../types/ids.ts';

export type RuntimeSignals = {
  'board:cue': DomainEvent;
  'board:signal': { nodeId: NodeId; message: string; ping: boolean; iconId?: AtlasIconId };
  'camera:focusNode': {
    readonly nodeId: NodeId;
    readonly zoom?: number;
    readonly source?: 'auto' | 'manual';
  };
  'camera:resumeFollow': Record<string, never>;
  'camera:fitAll': { readonly animated: boolean };
  'audio:playSfx': { readonly sfxId: SfxId; readonly pitchShift?: number };
  'vfx:burst': {
    readonly nodeId: NodeId;
    readonly colorHex?: number;
    readonly count?: number;
  };
  'vfx:floatingText': {
    readonly nodeId: NodeId;
    readonly text: string;
    readonly tone: 'gold' | 'danger' | 'success' | 'info';
  };
  'vfx:dangerFlash': { readonly active: boolean };
  'board:reset': Record<string, never>;
  'ui:showToast': {
    readonly message: string;
    readonly tone: 'info' | 'warning' | 'danger' | 'success';
  };
};

type Listener<T> = (payload: T) => void;

/**
 * 表现层强类型事件总线（严禁 src/engine/ 与 src/ai/ import）。
 */
export class TypedEventBus<Events extends Record<string, unknown>> {
  private readonly listeners = new Map<keyof Events, Set<Listener<unknown>>>();

  on<K extends keyof Events>(event: K, fn: Listener<Events[K]>): () => void {
    const existing = this.listeners.get(event);
    const set = existing ?? new Set<Listener<unknown>>();
    if (!existing) {
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => {
      set.delete(fn as Listener<unknown>);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  hasListeners<K extends keyof Events>(event: K): boolean {
    const set = this.listeners.get(event);
    return set !== undefined && set.size > 0;
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    const snapshot = [...set];
    for (const fn of snapshot) {
      fn(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const runtimeBus = new TypedEventBus<RuntimeSignals>();
