// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CharacterDescriptionPanel } from '../CharacterDescriptionPanel';
import { CompanionsPanel } from '../CompanionsPanel';
import { ClassChoicesSection } from '../ClassChoicesSection';
import { InventoryHub } from '../InventoryHub';
import { blankCompanion, companionFromMonster } from '../../engine/companions';
import { choiceSlotsForLevel } from '../../engine/class-choices';
import { computeCarryLoad } from '../../engine/encumbrance';
import { BUILTIN_CONTENT_PACKS } from '../../engine/srd-packs';

afterEach(cleanup);

const monsters = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.category === 'monster' && e.monsterMeta);

describe('Description panel', () => {
  it('saves a field when it loses focus, and only when the text changed', () => {
    const onUpdate = vi.fn();
    render(<CharacterDescriptionPanel characterId="c1" details={{ age: '30' }} onUpdate={onUpdate} />);
    const appearance = screen.getByLabelText(/APPEARANCE/);
    fireEvent.change(appearance, { target: { value: 'Silver braid' } });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.blur(appearance);
    expect(onUpdate).toHaveBeenCalledWith({ appearance: 'Silver braid' });
    const age = screen.getByLabelText('AGE');
    fireEvent.blur(age);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    fireEvent.change(age, { target: { value: '' } });
    fireEvent.blur(age);
    expect(onUpdate).toHaveBeenLastCalledWith({ age: undefined });
  });
});

describe('Companions panel', () => {
  const baseProps = {
    monsters,
    inEncounterIds: new Set<string>(),
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    onAdjustHp: vi.fn(),
    onAddToEncounter: vi.fn(),
    onTriggerActivity: vi.fn(),
  };

  it('adds a creature from the list and a custom one', () => {
    const onAdd = vi.fn();
    render(<CompanionsPanel {...baseProps} companions={[]} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole('button', { name: 'Familiar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add familiar' }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: 'familiar', monsterId: expect.any(String) }));
    fireEvent.change(screen.getByLabelText('Custom creature name'), { target: { value: 'Pip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add custom' }));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: 'familiar', name: 'Pip', ac: 12, hp: 5 });
  });

  it('shows hit points, adjusts them, and confirms before removing', () => {
    const cat = companionFromMonster(monsters.find((m) => m.id === 'srd-beast-cat')!, 'companion', { name: 'Tom' });
    const onAdjustHp = vi.fn();
    const onRemove = vi.fn();
    render(<CompanionsPanel {...baseProps} companions={[cat]} onAdjustHp={onAdjustHp} onRemove={onRemove} />);
    expect(screen.getByLabelText('Tom hit points').textContent).toContain(`${cat.node.hp.max}/${cat.node.hp.max}`);
    fireEvent.click(screen.getByRole('button', { name: 'Damage Tom 5' }));
    expect(onAdjustHp).toHaveBeenCalledWith(cat.id, -5);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    expect(onRemove).toHaveBeenCalledWith(cat.id);
  });

  it('a companion attack goes out through the trigger callback with its name', () => {
    const cat = companionFromMonster(monsters.find((m) => m.id === 'srd-beast-cat')!, 'companion', { name: 'Tom' });
    const onTriggerActivity = vi.fn();
    render(<CompanionsPanel {...baseProps} companions={[cat]} onTriggerActivity={onTriggerActivity} />);
    const roll = screen.getAllByRole('button').find((b) => /claws|roll|attack/i.test(b.textContent ?? '') || /claws/i.test(b.getAttribute('aria-label') ?? ''));
    expect(roll).toBeTruthy();
    fireEvent.click(roll!);
    expect(onTriggerActivity).toHaveBeenCalled();
    expect(onTriggerActivity.mock.calls[0]![0]).toBe('Tom');
  });

  it('disables "To encounter" once the creature is in the encounter', () => {
    const c = blankCompanion('summon', 'Spirit', 13, 10);
    render(<CompanionsPanel {...baseProps} companions={[c]} inEncounterIds={new Set([c.id])} />);
    expect((screen.getByRole('button', { name: 'In encounter' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Class choices section', () => {
  it('limits picks to the slot count and shows the tally', () => {
    const slots = choiceSlotsForLevel('Sorcerer', 3, '2014');
    const options = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) => e.name.startsWith('Metamagic:'));
    const onToggleEntity = vi.fn();
    render(
      <ClassChoicesSection
        title="CLASS CHOICES"
        slots={slots}
        pool={options}
        sheet={{ items: [], ruleset: '2014' }}
        skillProficiencies={{} as never}
        selection={{ entityIds: [options[0]!.id], expertiseSkills: [] }}
        onToggleEntity={onToggleEntity}
        onToggleSkill={() => undefined}
      />
    );
    expect(screen.getByText('1 / 2 chosen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Twinned Spell/ }));
    expect(onToggleEntity).toHaveBeenCalledWith(expect.any(String), 'metamagic', 2);
  });
});

describe('Inventory carry readout', () => {
  const hub = (carry: ReturnType<typeof computeCarryLoad>) => (
    <InventoryHub
      mode="personal"
      characterName="Hero"
      items={[]}
      attunementCount={0}
      campaign={null}
      carry={carry}
      onToggleEquipped={() => {}}
      onToggleAttuned={() => {}}
      onUpdateQuantity={() => {}}
    />
  );
  const heavy = { id: 'x', name: 'Anvil', source: 'x', ruleset: '2014' as const, category: 'gear' as const, weight: 120, activities: [], entries: [] };

  it('is hidden when the rule is off and shows load and level otherwise', () => {
    const { rerender } = render(hub(computeCarryLoad([heavy], undefined, 10, 'Medium', 'off')));
    expect(screen.queryByTestId('carry-load')).toBeNull();
    rerender(hub(computeCarryLoad([heavy], undefined, 10, 'Medium', 'variant')));
    expect(screen.getByTestId('carry-load').textContent).toContain('Heavily encumbered');
    expect(screen.getByTestId('carry-load').textContent).toContain('120 / 150 lb');
  });
});
