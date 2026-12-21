import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { DEFAULT_BALANCE_CONFIG } from '../config/balance.ts';
import { ARCHIPELAGO_V2_MAP } from '../config/mapArchipelagoV2.ts';
import type { GameCommand } from '../engine/commands.ts';
import type { DomainEvent } from '../engine/events.ts';
import { executeCommand } from '../engine/reducer.ts';
import {
  createInitialGameState,
  type GameConfig,
  type GameOptions,
  type GameState,
} from '../engine/state.ts';
import { LocalSessionTransport } from '../runtime/transport.ts';
import type { NodeId, PlayerId } from '../types/ids.ts';
import { err, ok, type GameError, type Result } from '../types/result.ts';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  map: ARCHIPELAGO_V2_MAP,
  balance: DEFAULT_BALANCE_CONFIG,
};

const DEFAULT_OPTIONS: GameOptions = {
  seed: 'archipelago-v2-slice',
  humanName: '领主',
  aiPlayerIds: ['crimson', 'emerald'],
  ruleProfile: 'solo',
  pressureMode: 'standard',
  victoryMode: 'dual',
  cashGoal: 15000,
};

export type ClientGameCommand = GameCommand extends infer C
  ? C extends GameCommand
    ? Omit<C, 'clientSeq'>
    : never
  : never;

export interface GameStoreState {
  readonly config: GameConfig;
  readonly gameState: GameState;
  readonly selectedNodeId: NodeId | null;
  readonly lastEvents: readonly DomainEvent[];
  readonly lastError: GameError | null;
  readonly nextClientSeq: Readonly<Record<PlayerId, number>>;
  readonly dispatchCommand: (command: ClientGameCommand) => Result<void, GameError>;
  readonly selectNode: (nodeId: NodeId | null) => void;
  readonly startNewGame: (options?: Partial<GameOptions>) => void;
  readonly clearError: () => void;
}

const transport = new LocalSessionTransport();
let lastDispatchError: GameError | null = null;

export const useGameStore = create<GameStoreState>()(
  subscribeWithSelector((set, get) => {
    transport.setHandler((envelope) => {
      const current = get();
      const fullCommand = envelope as unknown as GameCommand;
      const res = executeCommand(current.gameState, fullCommand, current.config);
      if (!res.ok) {
        lastDispatchError = res.error;
        return err(res.error);
      }
      lastDispatchError = null;
      set((s) => ({
        gameState: res.value.nextState,
        lastEvents: res.value.events,
        lastError: null,
        nextClientSeq: {
          ...s.nextClientSeq,
          [fullCommand.actorId]: fullCommand.clientSeq + 1,
        },
      }));
      return ok(undefined);
    });

    return {
      config: DEFAULT_GAME_CONFIG,
      gameState: createInitialGameState(DEFAULT_OPTIONS, DEFAULT_GAME_CONFIG),
      selectedNodeId: null,
      lastEvents: [],
      lastError: null,
      nextClientSeq: { human: 1, crimson: 1, emerald: 1 },

      dispatchCommand: (partialCommand) => {
        const current = get();
        const seq = current.nextClientSeq[partialCommand.actorId] ?? 1;
        const fullCommand = { ...partialCommand, clientSeq: seq } as GameCommand;
        const dispatched = transport.dispatch(fullCommand);
        if (!dispatched.ok) {
          const error = lastDispatchError ?? dispatched.error;
          set({ lastError: error });
          return err(error);
        }
        return ok(undefined);
      },

      selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

      startNewGame: (override) => {
        const options: GameOptions = {
          ...DEFAULT_OPTIONS,
          ...override,
        };
        const nextGame = createInitialGameState(options, get().config);
        const seqs: Record<PlayerId, number> = {};
        for (const id of nextGame.playerOrder) {
          seqs[id] = 1;
        }
        set({
          gameState: nextGame,
          selectedNodeId: null,
          lastEvents: [],
          lastError: null,
          nextClientSeq: seqs,
        });
      },

      clearError: () => set({ lastError: null }),
    };
  }),
);
