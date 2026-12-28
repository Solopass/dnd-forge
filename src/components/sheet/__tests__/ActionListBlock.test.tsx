// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedActivity, ResolvedCharacterSheet } from '../../../types/character';
import { ActionListBlock } from '../ActionListBlock';
import type { ActionListState } from '../action-list';

afterEach(cleanup);

function makeReaction(id: string, name: string, description = ''): ResolvedActivity {
  return {
    id,
    name,
    economy: 'reaction',
    sourceName: name,
    description,
    tags: [],
  } as unknown as ResolvedActivity;
}

function makeList(overrides: Partial<ActionListState> = {}): ActionListState {
  return {
    pinnedIds: [],
    matchesFilter: () => true,
    togglePin: vi.fn(),
    upcastOverrides: {},
    setUpcastOverride: vi.fn(),
    damageTypeOverrides: {},
    setDamageTypeOverride: vi.fn(),
    rollMode: 'normal',
    setRollMode: vi.fn(),
    ...overrides,
  } as unknown as ActionListState;
}

describe('ActionListBlock reaction trigger hints', () => {
  it('renders trigger hints for known reactions matching the active filter only', () => {
    const shield = makeReaction('r-shield', 'Shield', '+5 AC');
    const counterspell = makeReaction('r-counter', 'Counterspell', 'Interrupt a spell');
    const sheet = {
      actionsByEconomy: {
        action: [],
        bonus_action: [],
        reaction: [shield, counterspell],
        free: [],
        special: [],
      },
      spellcasting: { slotsByLevel: {} },
    } as unknown as ResolvedCharacterSheet;

    const { rerender } = render(
      <ActionListBlock
        sheet={sheet}
        list={makeList()}
        onTriggerActivity={vi.fn()}
        onRollInlineExpression={vi.fn()}
      />
    );

    const allTriggers = screen.getByText(/Triggers:/);
    expect(allTriggers.textContent).toContain('Shield');
    expect(allTriggers.textContent).toContain('Counterspell');

    rerender(
      <ActionListBlock
        sheet={sheet}
        list={makeList({ matchesFilter: (act) => act.name === 'Counterspell' })}
        onTriggerActivity={vi.fn()}
        onRollInlineExpression={vi.fn()}
      />
    );

    const filteredTriggers = screen.getByText(/Triggers:/);
    expect(filteredTriggers.textContent).toContain('Counterspell');
    expect(filteredTriggers.textContent).not.toContain('Shield');
  });
});
