import { useMemo, useState } from 'react';
import { Companion, CompanionKind } from '../types/character';
import { Activity, CompendiumEntity } from '../types/compendium';
import { COMPANION_KINDS, COMPANION_KIND_LABELS, isFindFamiliarForm } from '../engine/companions';
import type { AddCompanionInput } from '../state/store/companions';
import { MonsterStatblock } from './MonsterStatblock';
import { useContextMenu } from './ContextMenuProvider';
import type { ContextMenuItem } from './ContextMenu';

interface CompanionsPanelProps {
  companions: Companion[];
  /** Compendium creatures with a statblock (monsters). */
  monsters: CompendiumEntity[];
  inEncounterIds: ReadonlySet<string>;
  onAdd: (input: AddCompanionInput) => void;
  onRemove: (id: string) => void;
  onAdjustHp: (id: string, delta: number) => void;
  onAddToEncounter: (id: string) => void;
  onTriggerActivity: (combatantName: string, act: Activity, targetIds?: string[]) => void;
}

const HP_STEPS = [-5, -1, 1, 5] as const;

/** Animal companions, familiars and summons on the sheet. Statblocks come from `MonsterStatblock`; rolls go through the usual roll path (and the game log). */
export function CompanionsPanel({
  companions,
  monsters,
  inEncounterIds,
  onAdd,
  onRemove,
  onAdjustHp,
  onAddToEncounter,
  onTriggerActivity,
}: CompanionsPanelProps) {
  const contextMenu = useContextMenu();
  const [kind, setKind] = useState<CompanionKind>('companion');
  const [query, setQuery] = useState('');
  const [monsterId, setMonsterId] = useState('');
  const [formsOnly, setFormsOnly] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customAc, setCustomAc] = useState(12);
  const [customHp, setCustomHp] = useState(5);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    return monsters
      .filter((m) => (!q || m.name.toLowerCase().includes(q)) && (!(kind === 'familiar' && formsOnly) || isFindFamiliarForm(m.name)))
      .filter((m) => {
        const key = `${m.name.toLowerCase()}|${m.ruleset}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 80);
  }, [monsters, query, kind, formsOnly]);

  const chosen = options.some((o) => o.id === monsterId) ? monsterId : (options[0]?.id ?? '');

  return (
    <section className="card forge-stack" data-testid="companions-panel">
      <div className="card-header">
        <div className="forge-section-label">COMPANIONS &amp; FAMILIARS ({companions.length})</div>
      </div>

      {companions.length === 0 && (
        <div className="forge-muted text-sm">No companions yet. Add an animal companion, a familiar or a summoned creature below.</div>
      )}

      {companions.map((c) => {
        const inEnc = inEncounterIds.has(c.id);
        return (
          <div
            key={c.id}
            className="subpanel forge-stack"
            data-testid={`companion-${c.id}`}
            onContextMenu={(e) => {
              const items: ContextMenuItem[] = [
                { key: 'g-comp', group: c.node.name },
                {
                  key: 'hp-quick',
                  label: 'Quick HP',
                  pills: HP_STEPS.map((step) => ({
                    key: `hp-${step}`,
                    label: step > 0 ? `+${step}` : String(step),
                    onSelect: () => onAdjustHp(c.id, step),
                  })),
                },
                {
                  key: 'to-enc',
                  label: inEnc ? 'Already in encounter' : 'Add to encounter',
                  disabled: inEnc,
                  onSelect: () => onAddToEncounter(c.id),
                },
                {
                  key: 'copy',
                  label: 'Copy name',
                  onSelect: () => {
                    try {
                      void navigator.clipboard?.writeText(c.node.name);
                    } catch {
                      // ignore clipboard failure
                    }
                  },
                },
                {
                  key: 'remove',
                  label: 'Remove companion…',
                  danger: true,
                  onSelect: () => setConfirmRemoveId(c.id),
                },
              ];
              contextMenu.openFromEvent(e, `${c.node.name} actions`, items);
            }}
          >
            <div className="forge-row-between wrap gap-2">
              <div className="forge-row gap-2">
                <strong>{c.node.name}</strong>
                <span className="badge">{COMPANION_KIND_LABELS[c.kind]}</span>
                <span className="badge tabular">AC {c.node.ac}</span>
                <span className={`badge tabular ${c.node.hp.current === 0 ? 'badge--danger' : ''}`} aria-label={`${c.node.name} hit points`}>
                  HP {c.node.hp.current}/{c.node.hp.max}
                  {c.node.hp.temp > 0 ? ` (+${c.node.hp.temp})` : ''}
                </span>
              </div>
              <div className="forge-row gap-1">
                {HP_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    className={`btn btn-sm ${step < 0 ? 'btn-danger' : ''}`}
                    aria-label={`${step > 0 ? 'Heal' : 'Damage'} ${c.node.name} ${Math.abs(step)}`}
                    onClick={() => onAdjustHp(c.id, step)}
                  >
                    {step > 0 ? `+${step}` : step}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={inEnc}
                  title={inEnc ? 'Already in the encounter' : 'Add this creature to the current encounter (a copy with its own hit points)'}
                  onClick={() => onAddToEncounter(c.id)}
                >
                  {inEnc ? 'In encounter' : 'To encounter'}
                </button>
                {confirmRemoveId === c.id ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => {
                        onRemove(c.id);
                        setConfirmRemoveId(null);
                      }}
                    >
                      Confirm remove
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setConfirmRemoveId(null)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm" onClick={() => setConfirmRemoveId(c.id)}>
                    Remove
                  </button>
                )}
              </div>
            </div>
            <details>
              <summary className="forge-muted text-sm clickable">Statblock and actions</summary>
              <MonsterStatblock combatant={c.node} playerView={false} onTriggerActivity={onTriggerActivity} />
            </details>
          </div>
        );
      })}

      <div className="subpanel forge-stack">
        <div className="forge-section-label">ADD</div>
        <div className="pill-row">
          {COMPANION_KINDS.map((k) => (
            <button key={k} type="button" className={`pill ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
              {COMPANION_KIND_LABELS[k]}
            </button>
          ))}
          {kind === 'familiar' && (
            <label className="forge-row gap-1 clickable text-sm">
              <input type="checkbox" checked={formsOnly} onChange={(e) => setFormsOnly(e.target.checked)} />
              <span>Find Familiar forms only</span>
            </label>
          )}
        </div>
        <div className="forge-row gap-2 wrap">
          <input
            type="text"
            className="forge-input"
            aria-label="Search creatures"
            placeholder="Search creatures..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select className="forge-input" aria-label="Creature" value={chosen} onChange={(e) => setMonsterId(e.target.value)}>
            {options.length === 0 && <option value="">No matching creatures</option>}
            {options.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (CR {m.monsterMeta?.cr ?? '?'}, {m.ruleset})
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary" disabled={!chosen} onClick={() => onAdd({ kind, monsterId: chosen })}>
            Add {COMPANION_KIND_LABELS[kind].toLowerCase()}
          </button>
        </div>
        <div className="forge-row gap-2 wrap">
          <input
            type="text"
            className="forge-input"
            aria-label="Custom creature name"
            placeholder="Or a custom creature: name"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
          />
          <label className="forge-row gap-1 text-sm">
            AC
            <input
              type="number"
              className="forge-input tabular"
              aria-label="Custom creature AC"
              min={0}
              max={40}
              value={customAc}
              onChange={(e) => setCustomAc(Number.parseInt(e.target.value, 10) || 0)}
            />
          </label>
          <label className="forge-row gap-1 text-sm">
            HP
            <input
              type="number"
              className="forge-input tabular"
              aria-label="Custom creature HP"
              min={1}
              value={customHp}
              onChange={(e) => setCustomHp(Number.parseInt(e.target.value, 10) || 1)}
            />
          </label>
          <button
            type="button"
            className="btn"
            disabled={!customName.trim()}
            onClick={() => {
              onAdd({ kind, name: customName.trim(), ac: customAc, hp: customHp });
              setCustomName('');
            }}
          >
            Add custom
          </button>
        </div>
      </div>
    </section>
  );
}
