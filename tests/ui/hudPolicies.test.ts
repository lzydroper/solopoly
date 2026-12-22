import { describe, expect, it } from 'vitest';
import {
  computeHoldProgress,
  IRREVERSIBLE_HOLD_MS,
  PRIMARY_DEBOUNCE_MS,
  resolveEscapeAction,
  shouldAllowDebouncedClick,
  shouldHideBottomDockForPending,
} from '../../src/ui/hudPolicies.ts';

describe('Story 3.3 HUD policies (3-tier Escape & S11 bottom dock)', () => {
  it('follows strict 3-tier Esc priority: targeting -> popover -> drawer -> preview -> settings', () => {
    expect(
      resolveEscapeAction({
        hasTargeting: true,
        hasPopover: true,
        hasDrawer: true,
        hasBridgePreview: true,
        hasCompendiumNotice: true,
        isSettingsOpen: true,
        pendingKind: null,
      }),
    ).toBe('EXIT_TARGETING');

    expect(
      resolveEscapeAction({
        hasTargeting: false,
        hasPopover: true,
        hasDrawer: true,
        hasBridgePreview: true,
        hasCompendiumNotice: true,
        isSettingsOpen: true,
        pendingKind: null,
      }),
    ).toBe('CLOSE_POPOVER');

    expect(
      resolveEscapeAction({
        hasTargeting: false,
        hasPopover: false,
        hasDrawer: true,
        hasBridgePreview: true,
        hasCompendiumNotice: true,
        isSettingsOpen: true,
        pendingKind: null,
      }),
    ).toBe('CLOSE_DRAWER');

    expect(
      resolveEscapeAction({
        hasTargeting: false,
        hasPopover: false,
        hasDrawer: false,
        hasBridgePreview: true,
        hasCompendiumNotice: false,
        isSettingsOpen: false,
        pendingKind: null,
      }),
    ).toBe('CLOSE_BRIDGE_PREVIEW');

    expect(
      resolveEscapeAction({
        hasTargeting: false,
        hasPopover: false,
        hasDrawer: false,
        hasBridgePreview: false,
        hasCompendiumNotice: false,
        isSettingsOpen: true,
        pendingKind: null,
      }),
    ).toBe('CLOSE_SETTINGS');

    expect(
      resolveEscapeAction({
        hasTargeting: false,
        hasPopover: false,
        hasDrawer: false,
        hasBridgePreview: false,
        hasCompendiumNotice: false,
        isSettingsOpen: false,
        pendingKind: null,
      }),
    ).toBe('OPEN_SETTINGS');
  });

  it('prevents Esc from skipping S11/S12/S14/S17 pending modals or stacking S16 above them', () => {
    for (const kind of [
      'JUNCTION_CHOICE',
      'TILE_ACTION',
      'DEBT_LIQUIDATION',
      'VICTORY_PROMPT',
    ] as const) {
      expect(
        resolveEscapeAction({
          hasTargeting: false,
          hasPopover: false,
          hasDrawer: false,
          hasBridgePreview: false,
          hasCompendiumNotice: false,
          isSettingsOpen: false,
          pendingKind: kind,
        }),
      ).toBe('IGNORE');
    }
  });

  it('enforces 250ms primary debounce and 800ms irreversible hold confirmation policies', () => {
    expect(PRIMARY_DEBOUNCE_MS).toBe(250);
    expect(IRREVERSIBLE_HOLD_MS).toBe(800);

    expect(shouldAllowDebouncedClick(0, 1000)).toBe(true);
    expect(shouldAllowDebouncedClick(1000, 1120)).toBe(false);
    expect(shouldAllowDebouncedClick(1000, 1249)).toBe(false);
    expect(shouldAllowDebouncedClick(1000, 1250)).toBe(true);

    expect(computeHoldProgress(0)).toEqual({ progress: 0, confirmed: false });
    expect(computeHoldProgress(400)).toEqual({ progress: 0.5, confirmed: false });
    expect(computeHoldProgress(799)).toEqual({ progress: 799 / 800, confirmed: false });
    expect(computeHoldProgress(800)).toEqual({ progress: 1, confirmed: true });
    expect(computeHoldProgress(1200)).toEqual({ progress: 1, confirmed: true });
  });

  it('hides bottom action dock only during S11 JUNCTION_CHOICE', () => {
    expect(shouldHideBottomDockForPending('JUNCTION_CHOICE')).toBe(true);
    expect(shouldHideBottomDockForPending('DEBT_LIQUIDATION')).toBe(false);
    expect(shouldHideBottomDockForPending('TILE_ACTION')).toBe(false);
    expect(shouldHideBottomDockForPending(null)).toBe(false);
  });
});
