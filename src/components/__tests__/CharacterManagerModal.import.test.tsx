// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { CharacterManagerModal } from '../CharacterManagerModal';
import { SEED_CHARACTER } from '../../state/seed';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

describe('Character JSON import (audit C5)', () => {
  afterEach(cleanup);

  // What the file holds is judged by the store action (`importCharacterJsonText`, see character-import.test.ts):
  // the dialog only hands over the text and the file name.
  it('hands the picked file to the import action, whatever it holds', async () => {
    const onImportCharacterJsonText = vi.fn(async () => true);
    const view = render(
      <CharacterManagerModal
        isOpen
        onClose={() => {}}
        characters={[SEED_CHARACTER]}
        activeCharacterId={SEED_CHARACTER.id}
        onSelectCharacter={() => {}}
        onOpenNewCharacter={() => {}}
        onOpenBuilderForActive={() => {}}
        onDuplicateCharacter={async () => {}}
        onDeleteCharacter={async () => {}}
        onImportDdbPdf={async () => {}}
        onImportCharacterJsonText={onImportCharacterJsonText}
      />
    );
    const input = view.container.querySelector<HTMLInputElement>('input[accept="application/json,.json"]')!;
    const file = new File(['{oops'], 'bad.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => '{oops' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onImportCharacterJsonText).toHaveBeenCalledWith('{oops', 'bad.json'));
  });

  it('calls onLoadStarterParty when clicking Load Starter Party and disables once loaded', async () => {
    const onLoadStarterParty = vi.fn(async () => {});
    const view = render(
      <CharacterManagerModal
        isOpen
        onClose={() => {}}
        characters={[SEED_CHARACTER]}
        activeCharacterId={SEED_CHARACTER.id}
        onSelectCharacter={() => {}}
        onOpenNewCharacter={() => {}}
        onOpenBuilderForActive={() => {}}
        onDuplicateCharacter={async () => {}}
        onDeleteCharacter={async () => {}}
        onImportDdbPdf={async () => {}}
        onLoadStarterParty={onLoadStarterParty}
        onImportCharacterJsonText={async () => true}
      />
    );
    const btn = view.getByRole('button', { name: 'Load Starter Party' });
    fireEvent.click(btn);
    await waitFor(() => expect(onLoadStarterParty).toHaveBeenCalledTimes(1));

    view.rerender(
      <CharacterManagerModal
        isOpen
        onClose={() => {}}
        characters={[SEED_CHARACTER]}
        activeCharacterId={SEED_CHARACTER.id}
        onSelectCharacter={() => {}}
        onOpenNewCharacter={() => {}}
        onOpenBuilderForActive={() => {}}
        onDuplicateCharacter={async () => {}}
        onDeleteCharacter={async () => {}}
        onImportDdbPdf={async () => {}}
        onLoadStarterParty={onLoadStarterParty}
        starterPartyLoaded
        onImportCharacterJsonText={async () => true}
      />
    );
    const loadedBtn = view.getByRole('button', { name: 'Starter Party Loaded' });
    expect((loadedBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches between 2014 and 2024 starter party rulesets and tracks loaded state independently', async () => {
    const onLoadStarterParty = vi.fn(async () => {});
    const view = render(
      <CharacterManagerModal
        isOpen
        onClose={() => {}}
        characters={[SEED_CHARACTER]}
        activeCharacterId={SEED_CHARACTER.id}
        onSelectCharacter={() => {}}
        onOpenNewCharacter={() => {}}
        onOpenBuilderForActive={() => {}}
        onDuplicateCharacter={async () => {}}
        onDeleteCharacter={async () => {}}
        onImportDdbPdf={async () => {}}
        onLoadStarterParty={onLoadStarterParty}
        starterPartyLoaded
        starterParty2024Loaded={false}
        onImportCharacterJsonText={async () => true}
      />
    );
    expect((view.getByRole('button', { name: 'Starter Party Loaded' }) as HTMLButtonElement).disabled).toBe(true);

    const rulesetSelect = view.getByLabelText('Starter party ruleset') as HTMLSelectElement;
    fireEvent.change(rulesetSelect, { target: { value: '2024' } });

    const load2024Btn = view.getByRole('button', { name: 'Load Starter Party' }) as HTMLButtonElement;
    expect(load2024Btn.disabled).toBe(false);
    fireEvent.click(load2024Btn);
    await waitFor(() => expect(onLoadStarterParty).toHaveBeenCalledWith('2024'));
  });
});
