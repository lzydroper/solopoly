import type { CommissionChoice } from '../config/voyage.ts';
import type {
  BountyId,
  BridgeId,
  EventId,
  IslandId,
  ItemId,
  MarketResource,
  MysteryOptionChoice,
  NodeId,
  PlayerId,
  RelicId,
  TalentId,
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
      readonly type: 'weather:changed';
      readonly turn: number;
      readonly from: WeatherId;
      readonly to: WeatherId;
    }
  | {
      readonly type: 'market:drifted';
      readonly turn: number;
      readonly timber: number;
      readonly crystal: number;
    }
  | {
      readonly type: 'market:traded';
      readonly playerId: PlayerId;
      readonly resource: MarketResource;
      readonly side: 'BUY' | 'SELL';
      readonly quantity: number;
      readonly unitPrice: number;
      readonly total: number;
    }
  | {
      readonly type: 'market:manipulatorActivated';
      readonly playerId: PlayerId;
      readonly turnsRemaining: number;
    }
  | {
      readonly type: 'market:manipulatorExpired';
      readonly turn: number;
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
      readonly commission?: Exclude<CommissionChoice, 'cash'>;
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
      readonly type: 'property:sold';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly wasMortgaged: boolean;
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
      readonly reason?: 'contest' | 'hunt';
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
      readonly type: 'mystery:resolved';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly eventId: EventId;
      readonly choice: MysteryOptionChoice;
    }
  | {
      readonly type: 'item:used';
      readonly playerId: PlayerId;
      readonly itemId: ItemId;
      readonly targetNodeId?: NodeId;
      readonly bridgeId?: BridgeId;
    }
  | {
      readonly type: 'item:overflowResolved';
      readonly playerId: PlayerId;
      readonly incomingItemId: ItemId;
      readonly replacedItemId: ItemId | null;
      readonly discarded: boolean;
    }
  | {
      readonly type: 'barricade:placed';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
    }
  | {
      readonly type: 'barricade:fined';
      readonly victimId: PlayerId;
      readonly ownerId: PlayerId;
      readonly nodeId: NodeId;
      readonly amount: number;
    }
  | {
      readonly type: 'bridge:toggled';
      readonly playerId: PlayerId;
      readonly bridgeId: BridgeId;
      readonly isOpen: boolean;
    }
  | {
      readonly type: 'terrain:terraformed';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly fromTerrain: TerrainId;
      readonly toTerrain: TerrainId;
    }
  | {
      readonly type: 'robot:deployed';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
    }
  | {
      readonly type: 'robot:duelResolved';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly challengerRoll: number;
      readonly robotRoll: number;
      readonly won: boolean;
      readonly penaltyGold: number;
      readonly poolAfter: number;
      readonly reversed: boolean;
      readonly pingPongStopped: boolean;
    }
  | {
      readonly type: 'robot:destroyed';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly poolWon: number;
    }
  | {
      readonly type: 'plunder:executed';
      readonly attackerId: PlayerId;
      readonly targetId: PlayerId;
      readonly goldStolen: number;
      readonly timberStolen: number;
      readonly crystalStolen: number;
    }
  | {
      readonly type: 'plunder:blockedByShield';
      readonly attackerId: PlayerId;
      readonly targetId: PlayerId;
    }
  | {
      readonly type: 'shield:stacked';
      readonly playerId: PlayerId;
      readonly stacks: number;
    }
  | {
      readonly type: 'hazard:blockedByShield';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly crystalFound: number;
    }
  | {
      readonly type: 'harvest:surged';
      readonly playerId: PlayerId;
      readonly goldEarned: number;
      readonly timberEarned: number;
      readonly crystalEarned: number;
      readonly usedFallback: boolean;
    }
  | {
      readonly type: 'teleport:warped';
      readonly playerId: PlayerId;
      readonly fromNodeId: NodeId;
      readonly toNodeId: NodeId;
      readonly harborEmergencySupply: boolean;
    }
  | {
      readonly type: 'property:evolved';
      readonly playerId: PlayerId;
      readonly nodeId: NodeId;
      readonly branch: 'fortress' | 'wonder';
      readonly isRemote: boolean;
      readonly goldPaid: number;
      readonly timberPaid: number;
      readonly crystalPaid: number;
    }
  | {
      readonly type: 'fortress:siphoned';
      readonly ownerId: PlayerId;
      readonly victimId: PlayerId;
      readonly nodeId: NodeId;
      readonly crystalStolen: number;
      readonly timberStolen: number;
    }
  | {
      readonly type: 'talent:unlocked';
      readonly playerId: PlayerId;
      readonly talentId: TalentId;
      readonly crystalPaid: number;
    }
  | {
      readonly type: 'bounty:completed';
      readonly playerId: PlayerId;
      readonly bountyId: BountyId;
      readonly order: number;
    }
  | {
      readonly type: 'relic:triggered';
      readonly playerId: PlayerId;
      readonly relicId: RelicId;
      readonly gold?: number;
      readonly timber?: number;
      readonly crystal?: number;
      readonly itemId?: ItemId;
    }
  | {
      readonly type: 'turn:ended';
      readonly turn: number;
      readonly playerId: PlayerId;
    };
