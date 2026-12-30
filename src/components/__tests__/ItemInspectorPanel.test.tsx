// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ItemInspectorPanel } from '../ItemInspectorPanel';
import { SEED_CHARACTER } from '../../state/seed';
import { computeCharacterSheet } from '../../engine/rules-math';
import type { CompendiumEntity } from '../../types/compendium';

function makeSheet(item: CompendiumEntity) {
  return computeCharacterSheet({ ...SEED_CHARACTER, items: [item] });
}

function renderPanel(item: CompendiumEntity, overrides: Partial<Parameters<typeof ItemInspectorPanel>[0]> = {}) {
  const onUpdateMagic = vi.fn();
  const onTriggerActivity = vi.fn();
  const view = render(
    <ItemInspectorPanel
      item={item}
      sheet={makeSheet(item)}
      onTriggerActivity={onTriggerActivity}
      onRollInlineExpression={() => {}}
      onToggleEquipped={() => {}}
      onTogglePrepared={() => {}}
      onToggleAttuned={() => {}}
      onUpdateQuantity={() => {}}
      onUpdateContainer={() => {}}
      onDepositToPartyStash={() => {}}
      onRemoveItem={() => {}}
      onUpdateMagic={onUpdateMagic}
      {...overrides}
    />
  );
  return { view, onUpdateMagic, onTriggerActivity };
}

describe('ItemInspectorPanel', () => {
  afterEach(cleanup);

  it('shows Base armor picker for multi-base-type magic armor without acFormula and sends acFormula patches', () => {
    const adamantine: CompendiumEntity = {
      id: 'item-adamantine',
      name: 'Adamantine Armor',
      source: 'SRD 5.1',
      ruleset: '2014',
      category: 'armor',
      entries: ['Armor (medium or heavy, but not hide), uncommon'],
      activities: [],
      equipped: true,
    };
    const { view, onUpdateMagic } = renderPanel(adamantine);
    const select = view.getByLabelText('Base armor') as HTMLSelectElement;
    expect(select.value).toBe('');

    fireEvent.change(select, { target: { value: '18:0' } });
    expect(onUpdateMagic).toHaveBeenCalledWith('item-adamantine', { acFormula: { base: 18, dexCap: 0 } });

    fireEvent.change(select, { target: { value: '15:2' } });
    expect(onUpdateMagic).toHaveBeenCalledWith('item-adamantine', { acFormula: { base: 15, dexCap: 2 } });

    fireEvent.change(select, { target: { value: '' } });
    expect(onUpdateMagic).toHaveBeenCalledWith('item-adamantine', { acFormula: null });
  });

  it('keeps Base armor picker visible after setting acFormula on a multi-base-type armor, and hides it on fixed armor', () => {
    const magicFlex: CompendiumEntity = {
      id: 'item-armor-plus-1',
      name: 'Armor +1',
      source: 'SRD 5.2',
      ruleset: '2024',
      category: 'armor',
      entries: ['Armor (Any Light, Medium, or Heavy)'],
      acFormula: { base: 16, dexCap: 0 },
      activities: [],
    };
    const flexView = renderPanel(magicFlex).view;
    expect((flexView.getByLabelText('Base armor') as HTMLSelectElement).value).toBe('16:0');
    cleanup();

    const fixedArmor: CompendiumEntity = {
      id: 'item-half-plate',
      name: 'Half Plate of Gleaming',
      source: 'SRD 5.1',
      ruleset: '2014',
      category: 'armor',
      entries: ['Armor (half plate), common'],
      acFormula: { base: 15, dexCap: 2 },
      activities: [],
    };
    const fixedView = renderPanel(fixedArmor).view;
    expect(fixedView.queryByLabelText('Base armor')).toBeNull();
  });

  it('lets the user pick a damage type and passes it on Cast and Ritual', () => {
    const choiceSpell: CompendiumEntity = {
      id: 'spl-choice',
      name: 'Choice Blast',
      source: 'Test',
      ruleset: '2024',
      category: 'spell',
      spellLevel: 1,
      ritual: true,
      prepared: true,
      entries: ['Choose Fire or Cold.'],
      activities: [
        {
          id: 'act-choice',
          name: 'Choice Blast',
          type: 'attack',
          actionEconomy: 'action',
          attackBonusFormula: '@prof+@spell',
          damageFormula: '3d6',
          damageTypeOptions: ['fire', 'cold'],
          resourceCost: { poolId: 'spell_slot_1', amount: 1 },
        },
      ],
    };
    const { view, onTriggerActivity } = renderPanel(choiceSpell);
    const picker = view.getByLabelText('Damage type for Choice Blast') as HTMLSelectElement;
    expect(picker.value).toBe('fire');

    fireEvent.change(picker, { target: { value: 'cold' } });
    expect(picker.value).toBe('cold');
    expect(view.getByText(/• 3d6 cold/i)).toBeTruthy();

    fireEvent.click(view.getByRole('button', { name: 'Attack Choice Blast' }));
    expect(onTriggerActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'act-choice', damageType: 'cold' }),
      1
    );

    fireEvent.click(view.getByRole('button', { name: 'Ritual' }));
    expect(onTriggerActivity).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'act-choice', damageType: 'cold' }),
      undefined,
      true
    );
  });

  it('shows PARTY STASH badge and Claim / stash qty controls instead of personal Equip/Container controls for stash items', () => {
    const onClaim = vi.fn();
    const onUpdateStashQty = vi.fn();
    const onToggleEquipped = vi.fn();
    const stashPotion: CompendiumEntity = {
      id: 'stash-pot',
      name: 'Potion of Healing',
      source: 'Party Stash',
      ruleset: '2024',
      category: 'gear',
      quantity: 4,
      entries: ['Regains 2d4 + 2 Hit Points.'],
      activities: [],
    };
    const { view } = renderPanel(stashPotion, {
      isPartyStashItem: true,
      onToggleEquipped,
      onClaimPartyStashItem: onClaim,
      onUpdatePartyStashQuantity: onUpdateStashQty,
    });

    expect(view.getByText('PARTY STASH')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Equip' })).toBeNull();
    expect(view.queryByLabelText('Item container')).toBeNull();
    expect(view.queryByRole('button', { name: '→ Party' })).toBeNull();

    fireEvent.click(view.getByLabelText('Decrease party stash quantity'));
    expect(onUpdateStashQty).toHaveBeenCalledWith('stash-pot', -1);

    fireEvent.click(view.getByLabelText('Increase party stash quantity'));
    expect(onUpdateStashQty).toHaveBeenCalledWith('stash-pot', 1);

    fireEvent.click(view.getByRole('button', { name: 'Claim 1 → Sheet' }));
    expect(onClaim).toHaveBeenCalledWith('stash-pot', 1);

    fireEvent.click(view.getByRole('button', { name: 'Claim All (4)' }));
    expect(onClaim).toHaveBeenCalledWith('stash-pot', 4);
  });
});
