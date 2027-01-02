import { WidgetId, WorkspaceLayoutConfig } from '../../types/layout';

const SHORT_LABELS: Record<WidgetId, string> = {
  vitals: 'Vitals',
  abilities: 'Abilities',
  skills: 'Skills',
  conditions: 'Cond.',
  buffs_actions: 'Actions',
  pinned_favorites: '★ Favs',
  spells: 'Spells',
  inventory: 'Gear',
  party_inventory: 'Party',
  features_notes: 'Notes',
  description: 'Desc.',
  companions: 'Comp.',
  combat_tracker: 'Combat',
  mini_vtt: 'Mini VTT',
  dice_console: 'Log',
  dm_notes: 'DM Notes',
  dm_loot: 'Stash',
  table_tools: 'Tables',
};

interface LayoutWireframePreviewProps {
  layout: WorkspaceLayoutConfig;
}

export function LayoutWireframePreview({ layout }: LayoutWireframePreviewProps) {
  const visible = layout.widgets.filter((w) => w.visible);
  const gapClass = layout.gap === 'tight' ? 'gap-tight' : layout.gap === 'wide' ? 'gap-wide' : '';

  return (
    <div
      className={`wireframe-grid ${gapClass}`.trim()}
      role="img"
      aria-label={`${layout.name} layout preview with ${visible.length} visible blocks`}
    >
      {visible.map((w) => {
        const spanClass = `wireframe-span-${w.colSpan}`;
        const heightClass = `wireframe-h-${w.heightPreset}`;
        const accentClass =
          w.accent === 'brand' ? 'wireframe-accent-brand' : w.accent === 'gold' ? 'wireframe-accent-gold' : '';
        return (
          <div
            key={w.id}
            className={`wireframe-cell ${spanClass} ${heightClass} ${accentClass}`.trim()}
            title={`${w.label} (${w.colSpan}/12)`}
          >
            {SHORT_LABELS[w.id]}
          </div>
        );
      })}
    </div>
  );
}
