import type { CommissionChoice } from '../config/voyage.ts';
import type {
  BridgeId,
  ItemId,
  MarketResource,
  MysteryOptionChoice,
  NodeId,
  PlayerId,
  TalentId,
} from '../types/ids.ts';
import type { TerraformTargetTerrain } from './items.ts';
import type { EvolutionBranch } from './state.ts';

export type FirstDiscoveryRewardChoice = 'GOLD' | 'MATERIALS' | 'ITEM';
export type { MarketResource, MysteryOptionChoice } from '../types/ids.ts';

export type BlackMarketStallAction =
  | { readonly kind: 'BUY_OFFER'; readonly index: number }
  | { readonly kind: 'BLIND_BOX' }
  | { readonly kind: 'SKIP' };

interface CommandBase {
  readonly actorId: PlayerId;
  readonly clientSeq: number;
}

export type GameCommand =
  | (CommandBase & { readonly type: 'SET_COMMISSION_REWARD'; readonly reward: CommissionChoice })
  | (CommandBase & { readonly type: 'ROLL_DICE' })
  | (CommandBase & { readonly type: 'CHOOSE_JUNCTION'; readonly nextNodeId: NodeId })
  | (CommandBase & {
      readonly type: 'RESOLVE_FIRST_DISCOVERY';
      readonly choice: FirstDiscoveryRewardChoice;
    })
  | (CommandBase & { readonly type: 'RESOLVE_PORTAL_CHOICE'; readonly warp: boolean })
  | (CommandBase & {
      readonly type: 'RESOLVE_BLACK_MARKET_STALL';
      readonly action: BlackMarketStallAction;
    })
  | (CommandBase & {
      readonly type: 'RESOLVE_MYSTERY_CHOICE';
      readonly choice: MysteryOptionChoice;
    })
  | (CommandBase & { readonly type: 'BUY_PROPERTY'; readonly nodeId: NodeId })
  | (CommandBase & {
      readonly type: 'UPGRADE_PROPERTY';
      readonly nodeId: NodeId;
      readonly isRemote: boolean;
    })
  | (CommandBase & { readonly type: 'RESOLVE_SHIELD_CHOICE'; readonly useShield: boolean })
  | (CommandBase & { readonly type: 'HOSTILE_BUYOUT'; readonly nodeId: NodeId })
  | (CommandBase & { readonly type: 'MORTGAGE_PROPERTY'; readonly nodeId: NodeId })
  | (CommandBase & { readonly type: 'SELL_PROPERTY'; readonly nodeId: NodeId })
  | (CommandBase & {
      readonly type: 'LIQUIDATE_RESOURCE';
      readonly resource: MarketResource;
      readonly quantity: number;
    })
  | (CommandBase & { readonly type: 'REDEEM_PROPERTY'; readonly nodeId: NodeId })
  | (CommandBase & {
      readonly type: 'RESOLVE_DEBT';
      readonly sellTimber: number;
      readonly sellCrystal: number;
      readonly mortgageNodeIds: readonly NodeId[];
      readonly sellNodeIds?: readonly NodeId[];
      readonly declareBankrupt?: boolean;
    })
  | (CommandBase & { readonly type: 'RESOLVE_VICTORY_PROMPT'; readonly enterEndless: boolean })
  | (CommandBase & { readonly type: 'SKIP_TILE_ACTION' })
  | (CommandBase & {
      readonly type: 'TRADE_MARKET';
      readonly resource: MarketResource;
      readonly side: 'BUY' | 'SELL';
      readonly quantity: number;
    })
  | (CommandBase & { readonly type: 'USE_MARKET_MANIPULATOR' })
  | (CommandBase & {
      readonly type: 'USE_ITEM';
      readonly itemId: ItemId;
      readonly targetNodeId?: NodeId;
      readonly bridgeId?: BridgeId;
      readonly diceValue?: number;
    })
  | (CommandBase & {
      readonly type: 'RESOLVE_TERRAFORM_CHOICE';
      readonly terrain: TerraformTargetTerrain;
    })
  | (CommandBase & { readonly type: 'RESOLVE_ROBOT_DUEL' })
  | (CommandBase & {
      readonly type: 'RESOLVE_ITEM_OVERFLOW';
      readonly replaceIndex: number | null;
    })
  | (CommandBase & {
      readonly type: 'UNLOCK_TALENT';
      readonly talentId: TalentId;
    })
  | (CommandBase & {
      readonly type: 'RESOLVE_LV4_EVOLUTION';
      readonly branch?: EvolutionBranch;
      readonly cancel?: boolean;
    })
  | (CommandBase & { readonly type: 'END_TURN' });
