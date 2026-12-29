import {
  BLOCK_LABELS,
  BLOCK_SIZES,
  CENTER_LABELS,
  DEFAULT_HERO_ITEMS,
  HERO_ITEM_IDS,
  HERO_ITEM_LABELS,
  PASSIVES_STRIP_LABELS,
  PASSIVES_STRIP_MODES,
  RAIL_MODES,
  STRIP_MODES,
  TICKER_FEED_IDS,
  TICKER_FEED_LABELS,
  TICKER_SPEEDS,
  TICKER_SPEED_LABELS,
  availableBlocks,
  getHeroItems,
  getPassivesBar,
  getTickerFeeds,
  getTickerSpeed,
  moveBlock,
  moveBlockToSide,
  moveCenter,
  moveHeroItem,
  setBlockHidden,
  setBlockSize,
  setCenterHidden,
  setCenterSize,
  setHeroItems,
  setPassivesBar,
  setRail,
  setStrip,
  setTickerSpeed,
  toggleHeroItem,
  toggleTickerFeed,
} from '../../engine/column-layout';
import { BUILTIN_LAYOUT_PRESETS, toggleWidgetVisibility } from '../../engine/layout-engine';
import { cleanPreset, newPresetId, cleanPresetName, type LayoutPreset } from '../../engine/layout-preset';
import { readPresets, writePresets } from '../../storage/layout-presets';
import type { WorkspaceLayoutConfig } from '../../types/layout';
import { useState } from 'react';
import type { BlockSize, ColumnLayoutConfig, ColumnLayoutKind, ColumnSide } from '../../types/column-layout';

interface Props {
  kind: ColumnLayoutKind;
  config: ColumnLayoutConfig;
  onChange: (fn: (cfg: ColumnLayoutConfig) => ColumnLayoutConfig) => void;
  onDone: () => void;
  onCancel: () => void;
  onReset: () => void;
  onOpenPresets?: () => void;
}

const SIZE_LABEL: Record<BlockSize, string> = { small: 'Small', normal: 'Normal', large: 'Large' };
const STRIP_LABEL = { slim: 'Slim', big: 'Big', hidden: 'Hidden' } as const;
const RAIL_LABEL = { full: 'Full', icons: 'Icons' } as const;

interface RowProps {
  label: string;
  hidden: boolean;
  size: BlockSize;
  canHide: boolean;
  canUp: boolean;
  canDown: boolean;
  /** Blocks can change side, centre sections cannot. */
  otherSide?: ColumnSide;
  onUp: () => void;
  onDown: () => void;
  onSide?: () => void;
  onHidden: (hidden: boolean) => void;
  onSize: (size: BlockSize) => void;
}

function Row(p: RowProps) {
  return (
    <li className={`customize-row ${p.hidden ? 'customize-row--hidden' : ''}`} data-hidden={p.hidden || undefined}>
      <span className="customize-row__name">{p.label}</span>
      <button type="button" className="btn customize-btn" disabled={!p.canUp} aria-label={`Move ${p.label} up`} onClick={p.onUp}>↑</button>
      <button type="button" className="btn customize-btn" disabled={!p.canDown} aria-label={`Move ${p.label} down`} onClick={p.onDown}>↓</button>
      {p.otherSide && p.onSide && (
        <button type="button" className="btn customize-btn" aria-label={`Move ${p.label} to the ${p.otherSide} column`} title={`Move to the ${p.otherSide} column`} onClick={p.onSide}>
          {p.otherSide === 'right' ? '→' : '←'}
        </button>
      )}
      <button
        type="button"
        className="btn customize-btn"
        aria-label={`${p.hidden ? 'Show' : 'Hide'} ${p.label}`}
        aria-pressed={p.hidden}
        disabled={!p.hidden && !p.canHide}
        title={!p.hidden && !p.canHide ? 'At least one stays visible' : undefined}
        onClick={() => p.onHidden(!p.hidden)}
      >
        {p.hidden ? 'Show' : 'Hide'}
      </button>
      <select className="forge-input customize-size" aria-label={`${p.label} size`} value={p.size} onChange={(e) => p.onSize(e.target.value as BlockSize)}>
        {BLOCK_SIZES.map((s) => (
          <option key={s} value={s}>{SIZE_LABEL[s]}</option>
        ))}
      </select>
    </li>
  );
}

/** The edit bar of Customize mode for Beyond Classic and Unified Command. Edits a draft: Done saves it, Cancel drops it, Reset goes back to this layout's defaults. */
export function CustomizeBar({ kind, config, onChange, onDone, onCancel, onReset, onOpenPresets }: Props) {
  const blocks = availableBlocks(kind, config);
  const visibleCount = blocks.filter((b) => !b.hidden).length;
  const centerVisible = config.center.filter((c) => !c.hidden).length;

  const blockGroup = (side: ColumnSide) => {
    const group = blocks.filter((b) => b.side === side);
    return (
      <div className="customize-group" role="group" aria-label={`${side === 'left' ? 'Left' : 'Right'} column blocks`}>
        <h3 className="customize-group__title">{side === 'left' ? 'Left column' : 'Right column'}</h3>
        {group.length === 0 ? (
          <p className="forge-muted text-sm">Empty. Move a block here with the arrow button.</p>
        ) : (
          <ul className="customize-list">
            {group.map((b, i) => (
              <Row
                key={b.id}
                label={BLOCK_LABELS[b.id]}
                hidden={b.hidden}
                size={b.size}
                canHide={visibleCount > 1}
                canUp={i > 0}
                canDown={i < group.length - 1}
                otherSide={side === 'left' ? 'right' : 'left'}
                onUp={() => onChange((c) => moveBlock(kind, c, b.id, -1))}
                onDown={() => onChange((c) => moveBlock(kind, c, b.id, 1))}
                onSide={() => onChange((c) => moveBlockToSide(c, b.id, side === 'left' ? 'right' : 'left'))}
                onHidden={(h) => onChange((c) => setBlockHidden(kind, c, b.id, h))}
                onSize={(s) => onChange((c) => setBlockSize(c, b.id, s))}
              />
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className="customize-bar" role="region" aria-label="Customize layout">
      <div className="customize-bar__head">
        <strong>Customize {kind === 'classic' ? 'Beyond Classic' : 'Unified Command'}</strong>
        <span className="forge-muted text-sm">Drag the column edges, or use the buttons. Nothing is saved until you press Done.</span>
        <span className="customize-bar__spacer" />
        {kind === 'classic' ? (
          <>
            <div className="customize-choice" role="group" aria-label="Top stats strip">
              <span className="text-sm">Top strip</span>
              {STRIP_MODES.map((m) => (
                <button key={m} type="button" className={`pill ${config.strip === m ? 'active' : ''}`} aria-pressed={config.strip === m} onClick={() => onChange((c) => setStrip(c, m))}>
                  {STRIP_LABEL[m]}
                </button>
              ))}
            </div>
            <div className="customize-choice" role="group" aria-label="Passives bar">
              <span className="text-sm">Passives bar</span>
              {PASSIVES_STRIP_MODES.map((m) => (
                <button key={m} type="button" className={`pill ${getPassivesBar(config) === m ? 'active' : ''}`} aria-pressed={getPassivesBar(config) === m} onClick={() => onChange((c) => setPassivesBar(c, m))}>
                  {PASSIVES_STRIP_LABELS[m]}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="customize-choice" role="group" aria-label="Nav bar">
            <span className="text-sm">Nav bar</span>
            {RAIL_MODES.map((m) => (
              <button key={m} type="button" className={`pill ${config.rail === m ? 'active' : ''}`} aria-pressed={config.rail === m} onClick={() => onChange((c) => setRail(c, m))}>
                {RAIL_LABEL[m]}
              </button>
            ))}
          </div>
        )}
        {onOpenPresets && <button type="button" className="btn" onClick={onOpenPresets}>Presets…</button>}
        <button type="button" className="btn" onClick={onReset} title="Back to this layout's defaults (Cancel still undoes it)">Reset</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>Done</button>
      </div>
      {kind === 'classic' && getPassivesBar(config) === 'ticker' && (
        <div className="customize-choice customize-choice--wrap" role="group" aria-label="Ticker feeds and speed">
          <span className="text-sm">Ticker feeds</span>
          {TICKER_FEED_IDS.map((f) => {
            const active = getTickerFeeds(config).includes(f);
            return (
              <button
                key={f}
                type="button"
                className={`pill ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => onChange((c) => toggleTickerFeed(c, f))}
              >
                {TICKER_FEED_LABELS[f]}
              </button>
            );
          })}
          <span className="text-sm">Speed</span>
          {TICKER_SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`pill ${getTickerSpeed(config) === s ? 'active' : ''}`}
              aria-pressed={getTickerSpeed(config) === s}
              onClick={() => onChange((c) => setTickerSpeed(c, s))}
            >
              {TICKER_SPEED_LABELS[s]}
            </button>
          ))}
        </div>
      )}
      <div className="customize-bar__groups">
        {blockGroup('left')}
        {blockGroup('right')}
        <div className="customize-group" role="group" aria-label="Centre sections">
          <h3 className="customize-group__title">{kind === 'classic' ? 'Centre tabs' : 'Centre sections'}</h3>
          <ul className="customize-list">
            {config.center.map((c, i) => (
              <Row
                key={c.id}
                label={CENTER_LABELS[c.id]}
                hidden={c.hidden}
                size={c.size}
                canHide={centerVisible > 1}
                canUp={i > 0}
                canDown={i < config.center.length - 1}
                onUp={() => onChange((cfg) => moveCenter(cfg, c.id, -1))}
                onDown={() => onChange((cfg) => moveCenter(cfg, c.id, 1))}
                onHidden={(h) => onChange((cfg) => setCenterHidden(cfg, c.id, h))}
                onSize={(s) => onChange((cfg) => setCenterSize(cfg, c.id, s))}
              />
            ))}
          </ul>
        </div>
        {kind === 'classic' && (
          <div className="customize-group" role="group" aria-label="Hero banner items">
            <div className="customize-group__head">
              <h3 className="customize-group__title">Hero bar items</h3>
              <button
                type="button"
                className="btn customize-btn"
                onClick={() => onChange((c) => setHeroItems(c, [...DEFAULT_HERO_ITEMS]))}
              >
                Default
              </button>
            </div>
            <ul className="customize-list">
              {getHeroItems(config).map((id, i, arr) => (
                <li key={id} className="customize-row">
                  <span className="customize-row__name">{HERO_ITEM_LABELS[id]}</span>
                  <button type="button" className="btn customize-btn" disabled={i === 0} aria-label={`Move ${HERO_ITEM_LABELS[id]} left`} onClick={() => onChange((c) => moveHeroItem(c, id, -1))}>↑</button>
                  <button type="button" className="btn customize-btn" disabled={i === arr.length - 1} aria-label={`Move ${HERO_ITEM_LABELS[id]} right`} onClick={() => onChange((c) => moveHeroItem(c, id, 1))}>↓</button>
                  <button type="button" className="btn customize-btn" aria-label={`Remove ${HERO_ITEM_LABELS[id]} from hero bar`} onClick={() => onChange((c) => toggleHeroItem(c, id))}>Hide</button>
                </li>
              ))}
              {HERO_ITEM_IDS.filter((id) => !getHeroItems(config).includes(id)).map((id) => (
                <li key={id} className="customize-row customize-row--hidden" data-hidden>
                  <span className="customize-row__name">{HERO_ITEM_LABELS[id]}</span>
                  <button type="button" className="btn customize-btn" aria-label={`Add ${HERO_ITEM_LABELS[id]} to hero bar`} onClick={() => onChange((c) => toggleHeroItem(c, id))}>Show</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

interface ModularBarProps {
  layout: WorkspaceLayoutConfig;
  onChange: (next: WorkspaceLayoutConfig) => void;
  onDone: () => void;
  onCancel: () => void;
  onReset: () => void;
  onOpenThemeStudio: () => void;
  onOpenPresets?: () => void;
}

/** The edit bar of Customize mode for Modular Grid: same Reset / Cancel / Done as the column layouts, plus loading and saving whole arrangements and restoring hidden blocks. */
export function ModularCustomizeBar({ layout, onChange, onDone, onCancel, onReset, onOpenThemeStudio, onOpenPresets }: ModularBarProps) {
  const [savedPresets, setSavedPresets] = useState<LayoutPreset[]>(() => readPresets().filter((p) => p.base === 'modular'));
  const [presetName, setPresetName] = useState('');
  const hidden = layout.widgets.filter((w) => !w.visible);
  const all = [...BUILTIN_LAYOUT_PRESETS, ...savedPresets.flatMap((p) => (p.modular ? [p.modular] : []))];
  return (
    <section className="customize-bar" role="region" aria-label="Customize layout">
      <div className="customize-bar__head">
        <strong>Customize Modular Grid</strong>
        <span className="forge-muted text-sm">Drag blocks to reorder, drag their edges to resize. Nothing is saved until you press Done.</span>
        <span className="customize-bar__spacer" />
        <select aria-label="Load layout preset" className="forge-input" value={layout.id} onChange={(e) => { const p = all.find((x) => x.id === e.target.value); if (p) onChange(structuredClone(p)); }}>
          {BUILTIN_LAYOUT_PRESETS.map((p) => <option key={p.id} value={p.id}>Preset: {p.name}</option>)}
          {savedPresets.map((p) => <option key={p.id} value={p.id}>Saved: {p.name}</option>)}
          {!all.some((p) => p.id === layout.id) && <option value={layout.id}>{layout.name}</option>}
        </select>
        <input aria-label="Save custom layout preset name" type="text" className="forge-input customize-bar__name" placeholder="Save preset as..." value={presetName} onChange={(e) => setPresetName(e.target.value)} />
        <button type="button" className="btn" onClick={() => {
          if (!presetName.trim()) return;
          const id = newPresetId();
          const fresh = cleanPreset({ id, name: cleanPresetName(presetName, 'My layout'), base: 'modular', modular: layout }, { keepId: true });
          if (!fresh) return;
          const rest = readPresets().filter((p) => p.name !== fresh.name);
          if (writePresets([fresh, ...rest]) === null) {
            setSavedPresets([fresh, ...rest].filter((p) => p.base === 'modular'));
            if (fresh.modular) onChange(structuredClone(fresh.modular));
          }
          setPresetName('');
        }}>Save Preset</button>
        {onOpenPresets && <button type="button" className="btn" onClick={onOpenPresets}>Presets…</button>}
        <button type="button" className="btn" onClick={onOpenThemeStudio}>Theme &amp; Share...</button>
        <button type="button" className="btn" onClick={onReset} title="Back to the default arrangement (Cancel still undoes it)">Reset</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>Done</button>
      </div>
      {hidden.length > 0 && (
        <div className="pill-row">
          <span className="muted-label">Hidden blocks (click to restore):</span>
          {hidden.map((hw) => (
            <button key={hw.id} type="button" className="pill" onClick={() => onChange(toggleWidgetVisibility(layout, hw.id))}>+ {hw.label}</button>
          ))}
        </div>
      )}
    </section>
  );
}
