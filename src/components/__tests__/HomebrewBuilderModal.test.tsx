// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HomebrewBuilderModal, type BuilderSeed } from '../HomebrewBuilderModal';
import type { SaveBuiltOptions, SaveBuiltResult } from '../../state/store/builders';
import { installDialogPolyfill } from './dialogPolyfill';
import { blankMonsterAction, blankMonsterDraft, draftToEntity, type MonsterDraft } from '../../engine/entity-builder';
import type { CompendiumEntity } from '../../types/compendium';

installDialogPolyfill();

const seed: BuilderSeed = { kind: 'monster', draft: null, nonce: 1 };

function renderModal(
  onSave = vi.fn(async (entity: CompendiumEntity, _options?: SaveBuiltOptions): Promise<SaveBuiltResult> => ({ ok: true, entity })),
  s: BuilderSeed = seed
) {
  render(<HomebrewBuilderModal isOpen onClose={() => {}} seed={s} onSave={onSave} />);
  return onSave;
}

describe('Homebrew Builder dialog', () => {
  afterEach(cleanup);

  it('has the three tabs and the monster form on top', () => {
    renderModal();
    expect(screen.getByText('Homebrew Builder')).toBeTruthy();
    for (const name of ['Monster', 'Spell', 'Item']) expect(screen.getByRole('tab', { name })).toBeTruthy();
    expect(screen.getByLabelText('Name')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Spell' }));
    expect(screen.getByLabelText('Level (0 = cantrip)')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Item' }));
    expect(screen.getByLabelText('Weight (lb)')).toBeTruthy();
  });

  it('shows field errors after a Save attempt and does not save', async () => {
    const onSave = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.getAllByText('Give the monster a name.').length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves a monster with a live preview, then clears the form', async () => {
    const onSave = renderModal();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ash Wraith' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Attack' }));
    fireEvent.change(screen.getByLabelText('Action name'), { target: { value: 'Touch' } });
    fireEvent.change(screen.getByLabelText('Damage dice'), { target: { value: '2d6' } });
    // the preview shows the finished stat block (read-only: no Roll button)
    const preview = screen.getByLabelText('Preview');
    expect(preview.textContent).toContain('Ash Wraith');
    expect(preview.textContent).toContain('Touch');
    expect(screen.queryByRole('button', { name: 'Roll' })).toBeNull();
    expect(screen.getByText(/Rough estimate/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save and add to encounter' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [entity, options] = onSave.mock.calls[0]!;
    expect(entity).toMatchObject({ name: 'Ash Wraith', category: 'monster', source: 'Homebrew', ruleset: 'homebrew' });
    expect(options).toEqual({ addToEncounter: true });
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Saved "Ash Wraith"'));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
  });

  it('edits the save a hit forces, and lets an attack deal no damage', async () => {
    const onSave = renderModal();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ash Spider' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Attack' }));
    fireEvent.change(screen.getByLabelText('Action name'), { target: { value: 'Spit' } });
    fireEvent.change(screen.getByLabelText('Damage dice'), { target: { value: '' } });
    expect(screen.queryByLabelText('Forced save DC')).toBeNull();
    fireEvent.click(screen.getByLabelText('A hit forces a save for extra damage'));
    fireEvent.change(screen.getByLabelText('Forced save DC'), { target: { value: '14' } });
    fireEvent.change(screen.getByLabelText('Extra damage dice'), { target: { value: '3d8' } });
    fireEvent.change(screen.getByLabelText('On a successful save'), { target: { value: 'none' } });
    expect(screen.getByLabelText('Preview').textContent).toContain('DC 14 CON save: 3d8 poison, none on a success');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const spit = onSave.mock.calls[0]![0].activities[0]!;
    expect(spit).toMatchObject({ type: 'attack', hitSave: { ability: 'con', dc: 14, damageFormula: '3d8', damageType: 'poison', onSuccess: 'none' } });
    expect(spit.damageFormula).toBeUndefined();
  });

  it('offers add to sheet for a spell and starts from a copied draft', async () => {
    const draft: MonsterDraft = { ...blankMonsterDraft(), name: 'Wolf (copy)', actions: [{ ...blankMonsterAction('attack'), name: 'Bite' }] };
    renderModal(undefined, { kind: 'monster', draft, nonce: 2 });
    await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Wolf (copy)'));
    expect(draftToEntity(draft).ok).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Spell' }));
    expect(screen.getByRole('button', { name: 'Save and add to sheet' })).toBeTruthy();
  });
});
