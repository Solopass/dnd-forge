// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../BackupBanner', () => ({ BackupBanner: () => null }));
vi.mock('../AutoDmBanner', () => ({ AutoDmBanner: () => null }));
vi.mock('../HeroBannerChips', () => ({ HeroBannerChips: () => null }));

import { AppBanners } from '../AppBanners';
import type { AppSectionProps } from '../types';

afterEach(cleanup);

function makeProps(activeEffects: Array<{ id: string; name: string; sourceCombatantId: string; targetCombatantId: string; isConcentration: boolean }>): AppSectionProps {
  return {
    store: {
      claimedTokenId: null,
      pendingConcDc: 12,
      pendingRollRequest: null,
      initiativeAlert: false,
      backupStatus: { ready: false, lastAt: null, permission: 'granted', error: null },
      autoDm: null,
      rawChar: {
        id: 'pc-1',
        name: 'Pip',
        species: 'Gnome',
        conditions: [],
        avatarUrl: undefined,
      },
      encounter: {
        initiativeRolled: true,
        combatants: [
          { id: 'pc-1', name: 'Pip', initiative: 14 },
          { id: 'ally-1', name: 'Brenna', initiative: 12 },
          { id: 'foe-1', name: 'Goblin', initiative: 10 },
        ],
        activeEffects,
      },
      resolvedSheet: {
        attunementCount: 0,
        initiative: { final: 2 },
      },
      rollConcentrationSave: vi.fn(),
      dropConcentration: vi.fn(),
    },
    ui: {
      setBuilderOpen: vi.fn(),
      setGearOpen: vi.fn(),
      modularMode: false,
      uiMode: 'unified',
      showClassicCombat: false,
      setShowClassicCombat: vi.fn(),
      isPlayerRole: false,
      charLevel: 3,
      classSummary: 'Wizard 3',
      columns: { config: { strip: 'hidden' } },
    },
  } as unknown as AppSectionProps;
}

describe('AppBanners concentration cleanup hint', () => {
  it('lists single and multiple linked concentration effects and targets', () => {
    render(
      <AppBanners
        {...makeProps([
          { id: 'eff-1', name: 'Bless', sourceCombatantId: 'pc-1', targetCombatantId: 'ally-1', isConcentration: true },
          { id: 'eff-2', name: 'Hex', sourceCombatantId: 'pc-1', targetCombatantId: 'foe-1', isConcentration: true },
          { id: 'eff-3', name: 'Shield of Faith', sourceCombatantId: 'other', targetCombatantId: 'pc-1', isConcentration: true },
        ])}
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('DC 12');
    expect(alert.textContent).toContain('Bless, Hex');
    expect(alert.textContent).toContain('on Brenna, Goblin');
    expect(alert.textContent).not.toContain('Shield of Faith');
  });
});
