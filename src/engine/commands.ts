import type { NodeId, PlayerId } from '../types/ids.ts';

export type FirstDiscoveryRewardChoice = 'GOLD' | 'MATERIALS' | 'ITEM';
export type MysteryOptionChoice = 'SAFE' | 'RISKY';

export type BlackMarketStallAction =
  | { readonly kind: 'BUY_OFFER'; readonly index: number }
  | { readonly kind: 'BLIND_BOX' }
  | { readonly kind: 'SKIP' };

interface CommandBase {
  readonly actorId: PlayerId;
  readonly clientSeq: number;
}

export type GameCommand =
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
  | (CommandBase & { readonly type: 'REDEEM_PROPERTY'; readonly nodeId: NodeId })
  | (CommandBase & {
      readonly type: 'RESOLVE_DEBT';
      readonly sellTimber: number;
      readonly sellCrystal: number;
      readonly mortgageNodeIds: readonly NodeId[];
      readonly declareBankrupt?: boolean;
    })
  | (CommandBase & { readonly type: 'RESOLVE_VICTORY_PROMPT'; readonly enterEndless: boolean })
  | (CommandBase & { readonly type: 'SKIP_TILE_ACTION' })
  | (CommandBase & { readonly type: 'END_TURN' });
