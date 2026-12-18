import type {
  IslandId,
  ItemId,
  NodeId,
  PlayerId,
  RelicId,
  TerrainId,
  WeatherId,
} from '../types/ids.ts';

export type DomainEvent =
  | {
      readonly type: 'turn:started';
      readonly turn: number;
      readonly playerId: PlayerId;
      readonly weather: WeatherId;
    }
  | {
      readonly type: 'dice:rolled';
      readonly playerId: PlayerId;
      readonly values: readonly number[];
      readonly total: number;
    }
  | {
      readonly type: 'token:stepped';
      readonly playerId: PlayerId;
      readonly fromNodeId: NodeId;
      readonly toNodeId: NodeId;
      readonly remainingSteps: number;
    }
  | {
      readonly type: 'junction:paused';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly options: readonly NodeId[];
      readonly remainingSteps: number;
    }
  | {
      readonly type: 'stamp:collected';
      readonly playerId: PlayerId;
      readonly islandId: IslandId;
      readonly totalStamps: number;
    }
  | {
      readonly type: 'barricade:triggered';
      readonly playerId: PlayerId;
      readonly ownerId: PlayerId;
      readonly nodeId: NodeId;
    }
  | {
      readonly type: 'harbor:settled';
      readonly playerId: PlayerId;
      readonly stamps: number;
      readonly goldEarned: number;
      readonly crystalEarned: number;
    }
  | {
      readonly type: 'secret:discovered';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly rewardSummary?: string;
    }
  | {
      readonly type: 'facility:triggered';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly terrain: TerrainId;
    }
  | {
      readonly type: 'facility:cooldownSkipped';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly terrain: TerrainId;
      readonly cooldownRemaining: number;
    }
  | {
      readonly type: 'reward:granted';
      readonly playerId: PlayerId;
      readonly gold?: number;
      readonly timber?: number;
      readonly crystal?: number;
      readonly itemId?: ItemId;
      readonly relicId?: RelicId;
    }
  | {
      readonly type: 'portal:warped';
      readonly playerId: PlayerId;
      readonly fromNodeId: NodeId;
      readonly toNodeId: NodeId;
      readonly crystalEarned: number;
    }
  | {
      readonly type: 'hazard:struck';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldLost: number;
      readonly crystalFound: number;
    }
  | {
      readonly type: 'mystery:penalized';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldLost: number;
    }
  | {
      readonly type: 'turn:ended';
      readonly turn: number;
      readonly playerId: PlayerId;
    };
