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
      readonly timberEarned: number;
      readonly crystalEarned: number;
      readonly newVaultLevel?: number;
    }
  | {
      readonly type: 'property:bought';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly pricePaid: number;
    }
  | {
      readonly type: 'property:upgraded';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly fromLevel: number;
      readonly toLevel: number;
      readonly isRemote: boolean;
      readonly goldPaid: number;
      readonly timberPaid: number;
      readonly crystalPaid: number;
    }
  | {
      readonly type: 'inspection:paid';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldEarned: number;
    }
  | {
      readonly type: 'vault:promoted';
      readonly playerId: PlayerId;
      readonly fromLevel: number;
      readonly toLevel: number;
    }
  | {
      readonly type: 'toll:paid';
      readonly payerId: PlayerId;
      readonly ownerId: PlayerId;
      readonly nodeId: NodeId;
      readonly amount: number;
      readonly shieldUsed: boolean;
    }
  | {
      readonly type: 'tax:collected';
      readonly playerId: PlayerId;
      readonly turn: number;
      readonly amount: number;
    }
  | {
      readonly type: 'property:boughtOut';
      readonly buyerId: PlayerId;
      readonly previousOwnerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldPaid: number;
      readonly crystalPaid: number;
      readonly usedCoupon: boolean;
    }
  | {
      readonly type: 'property:mortgaged';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldReceived: number;
    }
  | {
      readonly type: 'property:redeemed';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly goldPaid: number;
    }
  | {
      readonly type: 'debt:triggered';
      readonly playerId: PlayerId;
      readonly creditorId: PlayerId | null;
      readonly amountDue: number;
    }
  | {
      readonly type: 'debt:resolved';
      readonly playerId: PlayerId;
      readonly amountPaid: number;
    }
  | {
      readonly type: 'player:bankrupt';
      readonly playerId: PlayerId;
      readonly creditorId: PlayerId | null;
      readonly bountyPaid: number;
    }
  | {
      readonly type: 'victory:triggered';
      readonly winnerId: PlayerId;
      readonly reason: 'CASH_GOAL' | 'ELIMINATION';
    }
  | {
      readonly type: 'game:endlessEntered';
      readonly turn: number;
      readonly playerId: PlayerId;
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
