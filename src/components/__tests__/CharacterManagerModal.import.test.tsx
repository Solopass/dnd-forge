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
});
