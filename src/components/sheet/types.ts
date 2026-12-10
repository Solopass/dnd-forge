import type { UiMode } from '../../engine/ui-mode';

/** Layout flavours a sheet block can be drawn for. `modular` = one widget of the Modular Grid. */
export type SheetVariant = UiMode | 'modular';

import type { ReactNode } from 'react';

/** One ready-made node per sheet block, built once in app/panels.tsx and drawn by the Modular Grid widgets. */
export interface SheetBlocks {
  hpNode: ReactNode;
  restNode: ReactNode;
  conditionsNode: ReactNode;
  abilitiesNode: ReactNode;
  skillsNode: ReactNode;
  resourcesNode: ReactNode;
  actionsNode: ReactNode;
  spellsNode: ReactNode;
  featuresNode: ReactNode;
}
