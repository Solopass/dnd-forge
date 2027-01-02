import { useRef, useState } from 'react';
import { ModalDialog } from './ModalDialog';
import {
  BASE_LABELS,
  BUILTIN_PRESETS,
  decodePresetText,
  encodePresetCode,
  MAX_PRESETS,
  presetFileName,
  presetFileText,
  presetShownBlocks,
  type LayoutPreset,
  type PresetBase,
} from '../engine/layout-preset';

import {
  HOTKEY_SLOTS,
  slotForPreset,
  type HotkeySlot,
  type PresetHotkeyMap,
} from '../storage/preset-hotkeys';

import type { LayoutRulesConfig } from '../storage/layout-rules';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  presets: LayoutPreset[];
  /** The layout in use now. */
  currentBase: PresetBase;
  /** Builds a preset from the layout in use (null when it cannot be read). */
  onCapture: (name: string) => LayoutPreset | null;
  onAdd: (preset: LayoutPreset) => string | null;
  onRename: (id: string, name: string) => string | null;
  onRemove: (id: string) => { preset: LayoutPreset; index: number } | null;
  onRestore: (preset: LayoutPreset, index: number) => string | null;
  onUse: (preset: LayoutPreset) => void;
  hotkeySlots?: PresetHotkeyMap;
  onSetHotkeySlot?: (presetId: string, slot: HotkeySlot | null) => void;
  onResetHotkeys?: () => void;
  layoutRules?: LayoutRulesConfig;
  activeCharacter?: { id: string; name: string };
  onSetCombatPreset?: (presetId: string | null) => void;
  onSetOutOfCombatPreset?: (presetId: string | null) => void;
  onSetCharacterPreset?: (characterId: string, presetId: string | null) => void;
}

function downloadText(name: string, text: string) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Save, rename, delete (with Undo), use, share and import layout presets. Layout only: no theme, house rules or character data. */
export function LayoutPresetsDialog({
  isOpen,
  onClose,
  presets,
  currentBase,
  onCapture,
  onAdd,
  onRename,
  onRemove,
  onRestore,
  onUse,
  hotkeySlots,
  onSetHotkeySlot,
  onResetHotkeys,
  layoutRules,
  activeCharacter,
  onSetCombatPreset,
  onSetOutOfCombatPreset,
  onSetCharacterPreset,
}: Props) {
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [undo, setUndo] = useState<{ preset: LayoutPreset; index: number } | null>(null);
  const [code, setCode] = useState<{ id: string; text: string } | null>(null);
  const [importText, setImportText] = useState('');
  const [incoming, setIncoming] = useState<LayoutPreset | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const save = () => {
    const p = onCapture(name);
    if (!p) return setNote('Could not read the layout in use.');
    const err = onAdd(p);
    if (err) return setNote(err);
    setName('');
    setNote(`Saved "${p.name}".`);
  };

  const preview = (text: string) => {
    setImportError(null);
    setIncoming(null);
    try {
      setIncoming(decodePresetText(text));
    } catch (e) {
      setImportError(e instanceof Error ? e.message : 'Could not read this layout.');
    }
  };

  const copyCode = async (p: LayoutPreset) => {
    const text = encodePresetCode(p);
    setCode({ id: p.id, text });
    try {
      await navigator.clipboard.writeText(text);
      setNote('Code copied. Anyone can paste it into Import.');
    } catch {
      setNote('Select the code below and copy it.');
    }
  };

  const row = (p: LayoutPreset, builtIn: boolean) => {
    const pinnedSlot = hotkeySlots ? slotForPreset(hotkeySlots, p.id) : null;
    return (
      <li key={p.id} className="layout-preset-row">
        <div className="layout-preset-row__main">
          {renaming?.id === p.id ? (
            <input
              className="forge-input"
              aria-label={`New name for ${p.name}`}
              value={renaming.text}
              maxLength={60}
              autoFocus
              onChange={(e) => setRenaming({ id: p.id, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const err = onRename(p.id, renaming.text);
                  setRenaming(null);
                  if (err) setNote(err);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setRenaming(null);
                }
              }}
            />
          ) : (
            <strong>{p.name}</strong>
          )}{' '}
          <span className="badge">{BASE_LABELS[p.base]}</span>
          {p.size !== 100 && <span className="badge">{p.size}%</span>}
          {pinnedSlot !== null && <span className="badge badge--accent tabular">Alt+{pinnedSlot}</span>}
          {builtIn && <span className="forge-muted text-sm"> built in</span>}
        </div>
        <div className="forge-row wrap">
          <button type="button" className="btn btn-primary" onClick={() => onUse(p)}>Use</button>
          {onSetHotkeySlot && (
            <select
              className="forge-input"
              aria-label={`Hotkey for ${p.name}`}
              value={pinnedSlot ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                onSetHotkeySlot(p.id, raw ? (Number(raw) as HotkeySlot) : null);
              }}
            >
              <option value="">No hotkey</option>
              {HOTKEY_SLOTS.map((s) => (
                <option key={s} value={s}>
                  Alt+{s}
                </option>
              ))}
            </select>
          )}
          {!builtIn && <button type="button" className="btn" onClick={() => setRenaming({ id: p.id, text: p.name })}>Rename</button>}
          <button type="button" className="btn" onClick={() => void copyCode(p)}>Copy code</button>
          <button type="button" className="btn" onClick={() => downloadText(presetFileName(p), presetFileText(p))}>Download</button>
          {!builtIn && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                const r = onRemove(p.id);
                if (r) {
                  setUndo(r);
                  setNote(null);
                }
              }}
            >
              Delete
            </button>
          )}
        </div>
        {code?.id === p.id && <textarea className="forge-input layout-preset-code" readOnly rows={3} aria-label="Layout code" value={code.text} onFocus={(e) => e.currentTarget.select()} />}
      </li>
    );
  };

  const shown = incoming ? presetShownBlocks(incoming) : [];

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="Layout presets" wide>
      <div className="forge-stack layout-presets">
        <div className="forge-row-between wrap gap-2">
          <p className="forge-muted text-sm">A preset is one layout (Beyond Classic, Unified Command or Modular Grid) and the sheet size. Pin favorites to Alt+1–9, cycle with Alt+[ / Alt+], or flip back with Alt+`.</p>
          {onResetHotkeys && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                onResetHotkeys();
                setNote('Reset layout hotkeys to defaults (Alt+1–4).');
              }}
            >
              Reset default hotkeys
            </button>
          )}
        </div>
        <section className="card forge-stack" aria-label="Save the layout in use">
          <strong>Save the layout in use ({BASE_LABELS[currentBase]})</strong>
          <div className="forge-row wrap">
            <input className="forge-input" aria-label="Preset name" placeholder="Preset name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
            <button type="button" className="btn btn-primary" onClick={save} disabled={presets.length >= MAX_PRESETS}>Save preset</button>
          </div>
          {presets.length >= MAX_PRESETS && <span className="forge-muted text-sm">You have {MAX_PRESETS} presets, the most that can be kept. Delete one first.</span>}
        </section>
        {note && <div role="status" className="forge-muted text-sm">{note}</div>}
        {undo && (
          <div role="status" className="forge-row">
            <span>Deleted "{undo.preset.name}".</span>
            <button type="button" className="btn" onClick={() => { const err = onRestore(undo.preset, undo.index); setUndo(null); if (err) setNote(err); }}>Undo</button>
          </div>
        )}
        <section className="card forge-stack" aria-label="Your presets">
          <strong>Your presets</strong>
          {presets.length === 0 ? <span className="forge-muted text-sm">None yet. Save the layout in use above.</span> : <ul className="layout-preset-list">{presets.map((p) => row(p, false))}</ul>}
        </section>
        {layoutRules && (onSetCombatPreset || onSetOutOfCombatPreset || onSetCharacterPreset) && (
          <section className="card forge-stack" aria-label="Auto-switch rules">
            <strong>Auto-switch &amp; character defaults</strong>
            <span className="forge-muted text-sm">Optional: automatically swap presets when combat starts, ends, or when switching characters (with an Undo toast).</span>
            {(() => {
              const allOptions = [...presets, ...BUILTIN_PRESETS];
              const renderOptions = () => (
                <>
                  <option value="">Off (keep current)</option>
                  {allOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({BASE_LABELS[p.base]})
                    </option>
                  ))}
                </>
              );
              return (
                <div className="forge-stack">
                  {onSetCombatPreset && (
                    <label className="forge-list-row">
                      <span>When combat starts</span>
                      <select
                        className="forge-input"
                        aria-label="Preset when combat starts"
                        value={layoutRules.combatPresetId ?? ''}
                        onChange={(e) => onSetCombatPreset(e.target.value || null)}
                      >
                        {renderOptions()}
                      </select>
                    </label>
                  )}
                  {onSetOutOfCombatPreset && (
                    <label className="forge-list-row">
                      <span>When combat ends</span>
                      <select
                        className="forge-input"
                        aria-label="Preset when combat ends"
                        value={layoutRules.outOfCombatPresetId ?? ''}
                        onChange={(e) => onSetOutOfCombatPreset(e.target.value || null)}
                      >
                        {renderOptions()}
                      </select>
                    </label>
                  )}
                  {onSetCharacterPreset && activeCharacter && (
                    <label className="forge-list-row">
                      <span>Default for {activeCharacter.name}</span>
                      <select
                        className="forge-input"
                        aria-label={`Default preset for ${activeCharacter.name}`}
                        value={layoutRules.characterPresetIds[activeCharacter.id] ?? ''}
                        onChange={(e) => onSetCharacterPreset(activeCharacter.id, e.target.value || null)}
                      >
                        {renderOptions()}
                      </select>
                    </label>
                  )}
                </div>
              );
            })()}
          </section>
        )}
        <section className="card forge-stack" aria-label="Built-in presets">
          <strong>Built in</strong>
          <ul className="layout-preset-list">{BUILTIN_PRESETS.map((p) => row(p, true))}</ul>
        </section>
        <section className="card forge-stack" aria-label="Import a layout">
          <strong>Import a layout</strong>
          <textarea className="forge-input" rows={3} aria-label="Layout code or file text" placeholder="Paste an SRL1: code here" value={importText} onChange={(e) => { setImportText(e.target.value); setIncoming(null); setImportError(null); }} />
          <div className="forge-row wrap">
            <button type="button" className="btn" onClick={() => preview(importText)}>Preview</button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Choose file…</button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              aria-label="Layout file"
              className="visually-hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > 64 * 1024) return setImportError('This file is too big to be a layout (over 64 KB).');
                void f.text().then((t) => { setImportText(t); preview(t); });
              }}
            />
          </div>
          {importError && <div role="alert" className="forge-muted text-sm">{importError}</div>}
          {incoming && (
            <div className="subpanel forge-stack layout-preset-preview" aria-label="Import preview">
              <div>
                <strong>{incoming.name}</strong> <span className="badge">{BASE_LABELS[incoming.base]}</span> <span className="badge">{incoming.size}%</span>
              </div>
              <div className="forge-muted text-sm">Shows: {shown.join(', ') || 'nothing'}</div>
              <div className="forge-row wrap">
                <button type="button" className="btn" onClick={() => { const err = onAdd(incoming); if (err) return setImportError(err); setNote(`Saved "${incoming.name}".`); setIncoming(null); setImportText(''); }}>Save</button>
                <button type="button" className="btn btn-primary" onClick={() => { const err = onAdd(incoming); if (err) return setImportError(err); onUse(incoming); setIncoming(null); setImportText(''); setNote(`Saved and using "${incoming.name}".`); }}>Save and use</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </ModalDialog>
  );
}
