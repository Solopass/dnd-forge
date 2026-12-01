import { useMemo } from 'react';
import {
  buildItemCards,
  buildMonsterCards,
  buildSheetModel,
  buildSpellCards,
  cardsPerPage,
  paginate,
  pickItemsForCards,
  pickSpellsForCards,
  type PrintCard,
  type PrintRequest,
} from '../../engine/print-model';
import { computeCharacterSheet } from '../../engine/rules-math';
import type { SheetStore } from '../app/types';
import type { AppUi } from '../app/useAppUiState';
import { PrintCharacterSheet } from './PrintCharacterSheet';
import { PrintCardPages } from './PrintCards';
import { PrintSessionPacket } from './PrintSessionPacket';

/** Renders the document for a print request. Used by the print root and by the dialog's Preview. */
export function PrintContent({ request, store, ui }: { request: PrintRequest; store: SheetStore; ui: AppUi }) {
  const { kind, options } = request;
  const characterId = request.characterId ?? store.rawChar.id;
  const raw = useMemo(() => {
    if (characterId === store.rawChar.id) return store.rawChar;
    return store.characterList.find((c) => c.id === characterId) ?? store.rawChar;
  }, [characterId, store.rawChar, store.characterList]);
  const sheet = useMemo(
    () => (raw.id === store.rawChar.id ? store.resolvedSheet : computeCharacterSheet(raw, store.houseRules)),
    [raw, store.rawChar.id, store.resolvedSheet, store.houseRules]
  );

  const className = `print-doc${options.blackAndWhite ? ' print-bw' : ''}`;

  if (kind === 'sheet') {
    return (
      <div className={className} data-print-kind="sheet">
        <PrintCharacterSheet model={buildSheetModel(raw, sheet, options)} />
      </div>
    );
  }
  if (kind === 'packet') {
    return (
      <div className={className} data-print-kind="packet">
        <PrintSessionPacket store={store} ui={ui} />
      </div>
    );
  }
  let cards: PrintCard[] = [];
  if (kind === 'spell-cards') cards = buildSpellCards(pickSpellsForCards(raw, options.includeUnprepared));
  else if (kind === 'item-cards') cards = buildItemCards(pickItemsForCards(raw));
  else cards = buildMonsterCards(store.encounter.combatants);
  return (
    <div className={className} data-print-kind={kind}>
      <PrintCardPages pages={paginate(cards, cardsPerPage(options.cardSize))} size={options.cardSize} />
    </div>
  );
}
