import { useMemo, useState } from 'react';
import type { InstalledPack } from '../types/pack';
import type { CompendiumEntity } from '../types/compendium';
import type { ContentFixApi } from './ContentFixesReview';
import { GAP_CODES, countGaps, findGapRows, withClass, withWeight } from '../engine/pack-gaps';
import { groupExactDuplicates } from '../engine/compendium-dedupe';
import { readStoredSourcePriority } from '../storage/source-priority';
import { fixPackJson, type SafeRepairCode } from '../engine/pack-autofix';

const AUTOFIX_LABEL: Record<SafeRepairCode, string> = {
  'cr-fraction': 'CR format',
  'dice-format': 'Dice format',
  'id-slug': 'Missing ID',
  'format-tags': 'Markup tags',
  encoding: 'Encoding',
};

const CODE_LABEL: Record<string, string> = {
  'spell-no-classes': 'No class list',
  'spell-no-activity': 'No cast button',
  'item-no-weight': 'No weight',
  'no-image': 'No image',
  'unknown-modifier-target': 'Unknown modifier',
  'unknown-formula-token': 'Unknown formula token',
  'damage-no-type': 'No damage type',
  'cantrip-no-scaling': 'Cantrip not scaling',
  'heal-no-mod': 'Heal without modifier',
  'spell-no-upcast': 'No upcast rule',
  'weapon-no-properties': 'No weapon data',
  'activity-type-mismatch': 'Activity type does not fit the text',
};

const MAX_ROWS = 100;

/** The Gaps tab: what installed packs still lack, with one-click routes to fill it as reviewable fixes. */
export function PackGapsPanel({
  fixApi,
  packs,
  onReportFix,
}: {
  fixApi: ContentFixApi;
  packs: readonly InstalledPack[];
  onReportFix: (entityId: string) => void;
}) {
  const [packId, setPackId] = useState<string>('all');
  const [code, setCode] = useState<string>('item-no-weight');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [weight, setWeight] = useState('1');
  const [cls, setCls] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const entities = useMemo(() => {
    const effective = fixApi.entities.map((e) => fixApi.getEffective(e.id) ?? e);
    const shadowedIds = new Set<string>();
    for (const group of groupExactDuplicates(effective, readStoredSourcePriority())) {
      for (const folded of group.folded) shadowedIds.add(folded.id);
    }
    return effective.filter((e) => Boolean(e.packId) && !shadowedIds.has(e.id));
  }, [fixApi]);

  const rows = useMemo(() => findGapRows(entities), [entities]);
  const inPack = useMemo(() => (packId === 'all' ? rows : rows.filter((r) => r.packId === packId)), [rows, packId]);
  const counts = useMemo(() => countGaps(inPack), [inPack]);
  const shown = inPack.filter((r) => r.code === code);
  const byId = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const autofixPreview = useMemo(() => {
    const scope = packId === 'all' ? entities : entities.filter((e) => e.packId === packId);
    const usedIds = new Set(entities.map((e) => e.id).filter(Boolean));
    const totals: Partial<Record<SafeRepairCode, number>> = {};
    const items: Array<{ entity: CompendiumEntity; fixed: CompendiumEntity; counts: Partial<Record<SafeRepairCode, number>> }> = [];
    for (const entity of scope) {
      const res = fixPackJson(JSON.stringify(entity), { packId: entity.packId, usedIds });
      if (!res.text) continue;
      let fixed: CompendiumEntity;
      try {
        fixed = JSON.parse(res.text) as CompendiumEntity;
      } catch {
        continue;
      }
      for (const [k, v] of Object.entries(res.counts) as Array<[SafeRepairCode, number]>) {
        totals[k] = (totals[k] ?? 0) + v;
      }
      items.push({ entity, fixed, counts: res.counts });
    }
    return { items, totals };
  }, [entities, packId]);

  const proposeAutofixes = async () => {
    if (autofixPreview.items.length === 0) return;
    setBusy(true);
    let ok = 0;
    const errors: string[] = [];
    try {
      for (const { entity, fixed, counts: itemCounts } of autofixPreview.items) {
        const summary = Object.entries(itemCounts)
          .map(([k, v]) => `${AUTOFIX_LABEL[k as SafeRepairCode] ?? k}: ${v}`)
          .join(', ');
        try {
          const r = await fixApi.propose(entity.id, fixed, `Safe mechanical autofix (${summary})`);
          if (r.ok) ok++;
          else errors.push(`${entity.name}: ${r.error}`);
        } catch (err) {
          errors.push(`${entity.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      setMessage(
        `${ok} autofix${ok === 1 ? '' : 'es'} proposed${errors.length ? `; ${errors.length} refused (${errors[0]})` : ''}. Review them in the Fixes tab.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const apply = async (note: string, edit: (e: CompendiumEntity) => CompendiumEntity) => {
    const targets = shown
      .filter((r) => picked.has(r.id))
      .map((r) => byId.get(r.id))
      .filter((e): e is CompendiumEntity => !!e);
    if (targets.length === 0) {
      setMessage('Tick at least one entry first.');
      return;
    }
    setBusy(true);
    let ok = 0;
    const errors: string[] = [];
    try {
      for (const e of targets) {
        try {
          const r = await fixApi.propose(e.id, edit(e), note);
          if (r.ok) ok++;
          else errors.push(`${e.name}: ${r.error}`);
        } catch (err) {
          errors.push(`${e.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      setPicked(new Set());
      setMessage(`${ok} fix${ok === 1 ? '' : 'es'} proposed${errors.length ? `; ${errors.length} refused (${errors[0]})` : ''}. Review them in the Fixes tab.`);
    } finally {
      setBusy(false);
    }
  };

  const weightNum = Number(weight);
  return (
    <section className="packs-panel" aria-label="Pack gaps">
      <h4 className="packs-panel__title">Pack gaps</h4>
      <p className="packs-panel__empty">
        What installed packs still lack. Fill gaps one by one with Report / fix, or tick several and propose the same value for all of them.
        Every change goes through the Fixes tab for review.
      </p>
      <div className="fix-form__row">
        <label className="fix-field packs-panel__field">
          <span>Pack</span>
          <select
            value={packId}
            onChange={(e) => {
              setPackId(e.target.value);
              setPicked(new Set());
            }}
          >
            <option value="all">All installed packs</option>
            {packs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="pill-row">
        {GAP_CODES.map((c) => (
          <button
            key={c}
            type="button"
            className={`pill ${code === c ? 'active' : ''}`}
            onClick={() => {
              setCode(c);
              setPicked(new Set());
            }}
          >
            {CODE_LABEL[c]} ({counts[c] ?? 0})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="packs-panel__empty">Nothing to fill here.</p>
      ) : (
        <>
          <div className="forge-row gap-2 wrap">
            <button type="button" className="btn" onClick={() => setPicked(new Set(shown.slice(0, MAX_ROWS).map((r) => r.id)))}>
              Tick all shown
            </button>
            <button type="button" className="btn" onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <span className="packs-panel__meta tabular">
              {picked.size} ticked - showing {Math.min(shown.length, MAX_ROWS)} of {shown.length}
            </span>
          </div>
          {code === 'item-no-weight' && (
            <div className="forge-row gap-2 wrap">
              <label className="fix-field">
                <span>Weight (lb)</span>
                <input type="number" min={0} step={0.25} value={weight} onChange={(e) => setWeight(e.target.value)} />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !Number.isFinite(weightNum) || weightNum < 0}
                onClick={() => apply(`Set weight to ${weightNum} lb (Gaps tab)`, (e) => withWeight(e, weightNum))}
              >
                Propose weight for ticked
              </button>
            </div>
          )}
          {code === 'spell-no-classes' && (
            <div className="forge-row gap-2 wrap">
              <label className="fix-field">
                <span>Add to class</span>
                <input value={cls} onChange={(e) => setCls(e.target.value)} placeholder="wizard" />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !cls.trim()}
                onClick={() => apply(`Add to the ${cls.trim().toLowerCase()} spell list (Gaps tab)`, (e) => withClass(e, cls))}
              >
                Propose class for ticked
              </button>
            </div>
          )}
          <ul className="packs-panel__list spell-list-editor__rows">
            {shown.slice(0, MAX_ROWS).map((r) => (
              <li key={`${r.id}-${r.code}`} className="forge-row gap-2">
                <label className="forge-row gap-2">
                  <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  <strong>{r.name}</strong>
                </label>
                <span className="badge">{r.category}</span>
                <span className="forge-muted text-xs">{r.detail.slice(0, 90)}</span>
                <button type="button" className="btn text-sm" onClick={() => onReportFix(r.id)}>
                  Report / fix
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="packs-panel__autofix" aria-label="Mechanical autofix preview">
        <div className="forge-row gap-2 wrap">
          <strong>Mechanical autofix preview</strong>
          {autofixPreview.items.length === 0 ? (
            <span className="forge-muted text-xs">No safe mechanical repairs detected.</span>
          ) : (
            <>
              <span className="packs-panel__meta tabular">
                {autofixPreview.items.length} entr{autofixPreview.items.length === 1 ? 'y' : 'ies'}
              </span>
              {(Object.entries(autofixPreview.totals) as Array<[SafeRepairCode, number]>).map(([k, v]) => (
                <span key={k} className="badge">
                  {AUTOFIX_LABEL[k] ?? k}: {v}
                </span>
              ))}
              <button type="button" className="btn btn-primary" disabled={busy} onClick={proposeAutofixes}>
                Propose autofixes ({autofixPreview.items.length})
              </button>
            </>
          )}
        </div>
        {autofixPreview.items.length > 0 && (
          <ul className="packs-panel__list spell-list-editor__rows">
            {autofixPreview.items.slice(0, 20).map(({ entity, counts: itemCounts }) => (
              <li key={`autofix-${entity.id}`} className="forge-row gap-2">
                <strong>{entity.name}</strong>
                <span className="badge">{entity.category}</span>
                <span className="forge-muted text-xs">
                  {Object.entries(itemCounts)
                    .map(([k, v]) => `${AUTOFIX_LABEL[k as SafeRepairCode] ?? k} (${v})`)
                    .join(', ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        {autofixPreview.items.length > 20 && (
          <p className="forge-muted text-xs">
            +{autofixPreview.items.length - 20} more entr{autofixPreview.items.length - 20 === 1 ? 'y' : 'ies'} will also be proposed.
          </p>
        )}
      </div>
      {message && (
        <p className="packs-panel__message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
