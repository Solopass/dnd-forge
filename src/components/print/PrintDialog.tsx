import { useEffect, useState } from 'react';
import {
  DEFAULT_PRINT_OPTIONS,
  PRINT_KIND_LABELS,
  type CardSize,
  type PrintKind,
  type PrintOptions,
  type PrintRequest,
} from '../../engine/print-model';
import type { SheetStore } from '../app/types';
import type { AppUi } from '../app/useAppUiState';
import { ModalDialog } from '../ModalDialog';
import { PrintContent } from './PrintContent';

const KINDS: PrintKind[] = ['sheet', 'spell-cards', 'item-cards', 'monster-cards', 'packet'];
const NEEDS_CHARACTER: PrintKind[] = ['sheet', 'spell-cards', 'item-cards'];
const IS_CARDS: PrintKind[] = ['spell-cards', 'item-cards', 'monster-cards'];

interface PrintDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Which document the dialog opens on; `nonce` makes every open a new request. */
  seed: { kind: PrintKind; nonce: number };
  store: SheetStore;
  ui: AppUi;
  onPrint: (request: PrintRequest) => void;
}

/** Choose what to print, preview it on screen, then open the browser's print dialog ("Save as PDF" lives there). */
export function PrintDialog({ isOpen, onClose, seed, store, ui, onPrint }: PrintDialogProps) {
  const [kind, setKind] = useState<PrintKind>(seed.kind);
  const [characterId, setCharacterId] = useState<string>(store.rawChar.id);
  const [options, setOptions] = useState<PrintOptions>(DEFAULT_PRINT_OPTIONS);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    setKind(seed.kind);
    setCharacterId(store.rawChar.id);
    setPreview(false);
    // Reset only when the dialog is asked to open again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed.nonce]);

  const setOption = <K extends keyof PrintOptions>(key: K, value: PrintOptions[K]) =>
    setOptions((prev) => ({ ...prev, [key]: value }));

  const request: PrintRequest = {
    kind,
    characterId: NEEDS_CHARACTER.includes(kind) ? characterId : undefined,
    options,
  };
  const characters = store.characterList.map((c) => (c.id === store.rawChar.id ? store.rawChar : c));

  return (
    <ModalDialog isOpen={isOpen} wide onClose={onClose} title="Print">
      <div className="print-dialog-form">
        <div className="print-dialog-row">
          <label>
            What{' '}
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as PrintKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {PRINT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          {NEEDS_CHARACTER.includes(kind) && (
            <label>
              Character{' '}
              <select className="input" value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {kind === 'monster-cards' && (
            <span className="forge-muted text-md">
              Monsters in the active encounter ({store.encounter.combatants.filter((c) => c.kind !== 'pc').length}).
            </span>
          )}
        </div>
        <div className="print-dialog-row">
          {(kind === 'spell-cards' || kind === 'sheet') && (
            <label>
              <input
                type="checkbox"
                checked={options.includeUnprepared}
                onChange={(e) => setOption('includeUnprepared', e.target.checked)}
              />{' '}
              Include unprepared spells
            </label>
          )}
          {IS_CARDS.includes(kind) && (
            <label>
              Card size{' '}
              <select
                className="input"
                value={options.cardSize}
                onChange={(e) => setOption('cardSize', e.target.value as CardSize)}
              >
                <option value="poker">Poker 2.5 × 3.5 in (9 per page)</option>
                <option value="large">Large 3.5 × 5 in (4 per page)</option>
              </select>
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={options.blackAndWhite}
              onChange={(e) => setOption('blackAndWhite', e.target.checked)}
            />{' '}
            Black and white
          </label>
        </div>
        <div className="print-dialog-row">
          <button type="button" className="btn" onClick={() => setPreview((v) => !v)} aria-pressed={preview}>
            {preview ? 'Hide preview' : 'Preview'}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onPrint(request)}>
            Print / Save as PDF
          </button>
          <span className="forge-muted text-md">Choose “Save as PDF” as the destination in the browser’s print window.</span>
        </div>
        {preview && (
          <div className="print-preview" id="print-preview" data-print-kind={kind}>
            <PrintContent request={request} store={store} ui={ui} />
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
