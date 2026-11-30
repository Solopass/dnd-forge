import { useMemo, useState } from 'react';
import type { CompendiumEntity } from '../types/compendium';
import { CLASS_DEFINITIONS } from '../engine/classes';
import { normalizeEntityName } from '../engine/compendium-dedupe';
import { exportSpellListsJson, normalizeClassKey } from '../engine/spell-list-editor';

export type SpellListOutcome = { ok: true } | { ok: false; error: string };

/** What the "Class spell lists" tab needs from the store. */
export interface SpellListApi {
  /** Spells you can pick from. */
  spells: readonly CompendiumEntity[];
  /** Your own saved lists, by class. */
  lists: Readonly<Record<string, readonly string[]>>;
  save: (cls: string, spellNames: readonly string[]) => Promise<SpellListOutcome>;
  /** Offers a text file for download. */
  download: (fileName: string, text: string) => void;
}

const MAX_ROWS = 150;

export function SpellListEditor({ api }: { api: SpellListApi }) {
  const [cls, setCls] = useState('artificer');
  const [filter, setFilter] = useState('');
  const [level, setLevel] = useState<'all' | number>('all');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [message, setMessage] = useState('');

  const key = normalizeClassKey(cls);
  const saved = useMemo(() => new Set((api.lists[key] ?? []).map((n) => n.toLowerCase())), [api.lists, key]);
  const current = picked ?? saved;

  const classNames = useMemo(() => {
    const set = new Set<string>(CLASS_DEFINITIONS.map((c) => c.className.toLowerCase()));
    for (const k of Object.keys(api.lists)) set.add(k);
    return [...set].sort();
  }, [api.lists]);

  /** One row per spell name (SRD 2014, SRD 2024 and Free5e copies fold together); ticking lists every spelling in the group. */
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; spell: CompendiumEntity; names: string[]; copies: CompendiumEntity[] }>();
    for (const sp of api.spells) {
      const k = normalizeEntityName(sp.name);
      const g = map.get(k);
      if (!g) map.set(k, { key: k, spell: sp, names: [sp.name], copies: [sp] });
      else {
        g.copies.push(sp);
        if (!g.names.some((n) => n.toLowerCase() === sp.name.toLowerCase())) g.names.push(sp.name);
      }
    }
    return [...map.values()];
  }, [api.spells]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return groups
      .filter((g) => (level === 'all' || (g.spell.spellLevel ?? 0) === level) && (!q || g.names.some((n) => n.toLowerCase().includes(q))))
      .sort((a, b) => (a.spell.spellLevel ?? 0) - (b.spell.spellLevel ?? 0) || a.spell.name.localeCompare(b.spell.name));
  }, [groups, filter, level]);

  const isTicked = (names: readonly string[]) => names.some((n) => current.has(n.toLowerCase()));
  const tickedCount = groups.filter((g) => isTicked(g.names)).length;

  const toggle = (names: readonly string[]) => {
    const next = new Set(current);
    if (isTicked(names)) for (const n of names) next.delete(n.toLowerCase());
    else for (const n of names) next.add(n.toLowerCase());
    setPicked(next);
  };

  const save = async () => {
    const names = [...new Map(api.spells.filter((s) => current.has(s.name.toLowerCase())).map((s) => [s.name.toLowerCase(), s.name])).values()];
    // keep names that were saved earlier but are not in the compendium right now (a pack not installed yet)
    for (const n of api.lists[key] ?? []) if (current.has(n.toLowerCase()) && !names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
    const res = await api.save(key, names);
    setMessage(res.ok ? `Saved ${names.length} spell names for ${key}.` : res.error);
    if (res.ok) setPicked(null);
  };

  const exportAll = () => {
    api.download('spell-lists.json', exportSpellListsJson(api.lists));
    setMessage('Downloaded spell-lists.json: paste its "spellLists" part into your pack.json.');
  };

  return (
    <section className="packs-panel" aria-label="Class spell lists">
      <h4 className="packs-panel__title">Class spell lists</h4>
      <p className="packs-panel__empty">
        Pick a class (Artificer, or any class from a pack), tick its spells and save. Level-Up then offers those spells to that class.
        Lists are stored in this browser and in backups. Export them to put them in a pack repo.
      </p>
      <div className="fix-form__row">
        <label className="fix-field packs-panel__field">
          <span>Class</span>
          <input
            list="spell-list-classes"
            value={cls}
            onChange={(e) => {
              setCls(e.target.value);
              setPicked(null);
            }}
          />
          <datalist id="spell-list-classes">
            {classNames.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="fix-field packs-panel__field">
          <span>Search spells</span>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="name contains..." />
        </label>
        <label className="fix-field">
          <span>Level</span>
          <select value={String(level)} onChange={(e) => setLevel(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
            <option value="all">All</option>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i}>
                {i === 0 ? 'Cantrip' : i}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="packs-panel__meta tabular">
        {tickedCount} ticked for {key || '(no class)'} - showing {Math.min(rows.length, MAX_ROWS)} of {rows.length} spells
      </p>
      <ul className="packs-panel__list spell-list-editor__rows">
        {rows.slice(0, MAX_ROWS).map((g) => {
          const s = g.spell;
          // locked only when every copy already lists the class; otherwise ticking covers the copies that do not
          const builtIn = g.copies.every((c) => (c.classes ?? []).some((cl) => cl.toLowerCase() === key));
          const sources = [...new Set(g.copies.map((c) => c.source))].join(', ');
          return (
            <li key={g.key}>
              <label className="forge-row gap-2">
                <input type="checkbox" checked={builtIn || isTicked(g.names)} disabled={builtIn} onChange={() => toggle(g.names)} />
                <span className="tabular">{s.spellLevel === 0 ? 'C' : (s.spellLevel ?? 0)}</span>
                <span>{s.name}</span>
                <span className="forge-muted text-xs" title="Copies of this spell in the compendium">{sources}</span>
                {builtIn && <span className="badge">already on the {key} list</span>}
              </label>
            </li>
          );
        })}
      </ul>
      <div className="forge-row gap-2 wrap">
        <button type="button" className="btn btn-primary" disabled={!key} onClick={save}>
          Save {key || 'list'}
        </button>
        <button type="button" className="btn" disabled={picked === null} onClick={() => setPicked(null)}>
          Undo changes
        </button>
        <button type="button" className="btn" disabled={Object.keys(api.lists).length === 0} onClick={exportAll}>
          Export to pack.json
        </button>
      </div>
      {message && (
        <p className="packs-panel__message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
