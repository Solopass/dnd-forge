// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventoryHub } from '../InventoryHub';
import { SpellsBlock } from '../sheet/SpellsBlock';
import { FeaturesBlock } from '../sheet/FeaturesBlock';
import { ActivityRow, type ActionListState } from '../sheet/action-list';
import { inspectRowClass } from '../sheet/inspect-row';
import { computeCharacterSheet, createBlankCharacter } from '../../engine/rules-math';
import type { CompendiumEntity } from '../../types/compendium';
import type { ResolvedActivity } from '../../types/character';

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

const noop = vi.fn();

const mkItem = (over: Partial<CompendiumEntity>): CompendiumEntity =>
  ({
    id: 'item-1',
    name: 'Longsword',
    category: 'weapon',
    ruleset: '2014',
    source: 'PHB',
    entries: ['A sturdy blade.'],
    activities: [],
    ...over,
  }) as CompendiumEntity;

const mkList = (): ActionListState => ({
  filter: 'all',
  setFilter: noop,
  search: '',
  setSearch: noop,
  spellbookFilter: 'all',
  setSpellbookFilter: noop,
  pinnedIds: [],
  togglePin: noop,
  upcastOverrides: {},
  setUpcastOverrides: noop,
  matchesFilter: () => true,
});

describe('inspectRowClass', () => {
  it('adds inspectable and inspected modifiers only when applicable', () => {
    expect(inspectRowClass('forge-list-row', false, false)).toBe('forge-list-row');
    expect(inspectRowClass('forge-list-row', false, true)).toBe('forge-list-row');
    expect(inspectRowClass('forge-list-row', true, false)).toBe('forge-list-row forge-list-row--inspectable');
    expect(inspectRowClass('forge-list-row', true, true)).toBe(
      'forge-list-row forge-list-row--inspectable forge-list-row--inspected'
    );
  });
});

describe('Full-row click to open Inspector', () => {
  it('InventoryHub opens inspector when clicking row chrome, ignores controls and selection, and highlights active item', () => {
    const onInspect = vi.fn();
    const onToggleEquipped = vi.fn();
    const onUpdateQuantity = vi.fn();
    const onUpdateContainer = vi.fn();

    render(
      <InventoryHub
        mode="personal"
        characterName="Pip"
        items={[mkItem({ id: 'sword-1', name: 'Sunblade', equipped: false })]}
        attunementCount={0}
        campaign={null}
        onToggleEquipped={onToggleEquipped}
        onToggleAttuned={noop}
        onUpdateQuantity={onUpdateQuantity}
        onUpdateContainer={onUpdateContainer}
        onInspectItem={onInspect}
        inspectedItemId="sword-1"
        defaultViewMode="list"
      />
    );

    const meta = screen.getByText('WEAPON');
    const row = meta.closest('.forge-list-row')!;
    expect(row.className).toContain('forge-list-row--inspectable');
    expect(row.className).toContain('forge-list-row--inspected');

    // Clicking non-interactive row text/area opens inspector.
    fireEvent.click(meta);
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith('sword-1');

    // Clicking nested controls must NOT trigger inspector.
    fireEvent.click(screen.getByRole('button', { name: 'Equip' }));
    expect(onToggleEquipped).toHaveBeenCalledWith('sword-1');
    fireEvent.click(screen.getByRole('button', { name: 'Increase Sunblade quantity' }));
    expect(onUpdateQuantity).toHaveBeenCalledWith('sword-1', 1);
    fireEvent.click(screen.getByLabelText('Sunblade container'));
    expect(onInspect).toHaveBeenCalledTimes(1);

    // Active text selection suppresses row click.
    const spy = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'WEAPON',
    } as unknown as Selection);
    fireEvent.click(meta);
    expect(onInspect).toHaveBeenCalledTimes(1);
    spy.mockRestore();

    // Non-primary click suppresses row click.
    fireEvent.click(meta, { button: 2 });
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it('SpellsBlock opens inspector from anywhere on spellbook row except Prepare button', () => {
    const onInspect = vi.fn();
    const onTogglePrepared = vi.fn();
    const char = createBlankCharacter('c1', 'Lyra');
    char.items = [
      mkItem({
        id: 'sp-1',
        name: 'Fireball',
        category: 'spell',
        spellLevel: 3,
        concentration: false,
        ritual: true,
        prepared: true,
      }),
    ];
    const sheet = computeCharacterSheet(char);

    render(
      <SpellsBlock
        sheet={sheet}
        rawChar={char}
        list={mkList()}
        onTriggerActivity={noop}
        onRollInlineExpression={noop}
        onTogglePrepared={onTogglePrepared}
        onInspectItem={onInspect}
        inspectedItemId="sp-1"
      />
    );

    const badge = screen.getByText('RITUAL');
    const row = badge.closest('.forge-list-row')!;
    expect(row.className).toContain('forge-list-row--inspected');

    fireEvent.click(badge);
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith('sp-1');

    fireEvent.click(screen.getByRole('button', { name: 'Prepared ★' }));
    expect(onTogglePrepared).toHaveBeenCalledWith('sp-1');
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it('FeaturesBlock opens inspector when clicking feature description or row area', () => {
    const onInspect = vi.fn();
    const char = createBlankCharacter('c2', 'Bram');
    char.items = [
      mkItem({
        id: 'feat-1',
        name: 'Second Wind',
        category: 'feature',
        entries: ['Regain hit points as a bonus action.'],
      }),
    ];
    const sheet = computeCharacterSheet(char);

    render(
      <FeaturesBlock
        sheet={sheet}
        rawChar={char}
        onRollInlineExpression={noop}
        onInspectItem={onInspect}
        inspectedItemId="feat-1"
      />
    );

    const desc = screen.getByText('Regain hit points as a bonus action.');
    const row = desc.closest('.forge-list-row')!;
    expect(row.className).toContain('forge-list-row--inspected');

    fireEvent.click(desc);
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith('feat-1');
  });

  it('ActivityRow opens inspector when clicking row chrome, ignores Pin and Use buttons', () => {
    const onInspect = vi.fn();
    const onTrigger = vi.fn();
    const char = createBlankCharacter('c3', 'Kael');
    const sheet = computeCharacterSheet(char);
    const act = {
      id: 'act-1',
      name: 'Slash',
      parentItemId: 'wpn-1',
      parentItemName: 'Longsword',
      parentCategory: 'weapon',
      economy: 'action',
      description: 'Melee weapon attack.',
      kind: 'attack',
    } as unknown as ResolvedActivity;

    render(
      <ActivityRow
        act={act}
        sheet={sheet}
        list={mkList()}
        onTriggerActivity={onTrigger}
        onRollInlineExpression={noop}
        onInspectItem={onInspect}
        inspectedItemId="wpn-1"
      />
    );

    const parentLabel = screen.getByText(/\(Longsword\)/);
    const row = parentLabel.closest('.forge-list-row')!;
    expect(row.className).toContain('forge-list-row--inspected');

    fireEvent.click(parentLabel);
    expect(onInspect).toHaveBeenCalledTimes(1);
    expect(onInspect).toHaveBeenCalledWith('wpn-1');

    fireEvent.click(screen.getByRole('button', { name: 'Pin Slash' }));
    expect(onInspect).toHaveBeenCalledTimes(1);
  });
});
