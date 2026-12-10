import { useEffect, useState } from 'react';
import { featChoicesMissing, featChoiceSpec, takenSpellLists } from '../engine/feat-choices';
import type { FeatChoices, RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { FeatChoicesSection } from './FeatChoicesSection';
import { ModalDialog } from './ModalDialog';

interface Props {
  /** The sheet feat being set up (null = closed). */
  item: CompendiumEntity | null;
  sheet: RawCharacterState;
  /** Feat data: the sheet copy's own, else the compendium entry's. */
  feat: CompendiumEntity['feat'];
  spellPool: readonly CompendiumEntity[];
  onList: (spell: CompendiumEntity, list: string) => boolean;
  onApply: (itemId: string, choices: FeatChoices) => void;
  onClose: () => void;
}

/** Small dialog for the choices a feat asks for, opened after "+ Sheet" and from the "Choose" badge. */
export function FeatChoicesDialog({ item, sheet, feat, spellPool, onList, onApply, onClose }: Props) {
  const [picks, setPicks] = useState<FeatChoices>({});
  const itemId = item?.id ?? null;
  useEffect(() => {
    setPicks(itemId ? { ...(sheet.featChoices?.[itemId] ?? {}) } : {});
    // reset only when another feat opens, not on every sheet change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  const missing = featChoicesMissing(feat, picks);
  const open = Boolean(item && feat && featChoiceSpec(feat));
  return (
    <ModalDialog isOpen={open} title={item ? `${item.name}: your choices` : 'Feat choices'} onClose={onClose}>
      {item && feat && (
        <div className="forge-stack">
          <FeatChoicesSection feat={feat} sheet={sheet} value={picks} onChange={setPicks} spellPool={spellPool} onList={onList} takenLists={takenSpellLists(sheet, item.name, item.id)} />
          {missing.length > 0 && <p className="forge-muted" role="status">Still to choose: {missing.join(', ')}. You can apply now and finish later.</p>}
          <div className="forge-row gap-3">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onApply(item.id, picks);
                onClose();
              }}
            >
              Apply
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Later
            </button>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
