import type { SheetPrintModel } from '../../engine/print-model';

const PROF_MARK = { '': '○', half: '◐', proficient: '●', expertise: '◉' } as const;

export function PrintCharacterSheet({ model }: { model: SheetPrintModel }) {
  const sc = model.spellcasting;
  return (
    <>
      <section className="print-page print-sheet-page">
        <h1>{model.name}</h1>
        <p className="print-sub">{model.subtitle}</p>
        <dl className="print-vitals">
          {model.vitals.map((v) => (
            <div key={v.label}>
              <dt>{v.label}</dt>
              <dd>{v.value}</dd>
            </div>
          ))}
        </dl>
        <div className="print-cols">
          <div>
            <h2>Abilities and saves</h2>
            <table className="print-table">
              <thead>
                <tr><th>Ability</th><th>Score</th><th>Mod</th><th>Save</th></tr>
              </thead>
              <tbody>
                {model.abilities.map((a) => (
                  <tr key={a.key}>
                    <td>{a.name}</td>
                    <td>{a.score}</td>
                    <td>{a.modifier}</td>
                    <td>{a.saveProficient ? '● ' : ''}{a.save}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h2>Attacks</h2>
            {model.attacks.length === 0 ? (
              <p className="print-muted">No weapon attacks.</p>
            ) : (
              <table className="print-table">
                <thead>
                  <tr><th>Attack</th><th>To hit</th><th>Damage</th></tr>
                </thead>
                <tbody>
                  {model.attacks.map((a, i) => (
                    <tr key={`${a.name}-${i}`}><td>{a.name}</td><td>{a.bonus}</td><td>{a.damage}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
            <h2>Proficiencies</h2>
            {model.proficiencies.map((p) => (
              <p key={p.label}><strong>{p.label}:</strong> {p.value}</p>
            ))}
          </div>
          <div>
            <h2>Skills</h2>
            <table className="print-table print-skills">
              <tbody>
                {model.skills.map((s) => (
                  <tr key={s.key}>
                    <td>{PROF_MARK[s.proficiency]}</td>
                    <td>{s.name}</td>
                    <td>{s.bonus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="print-muted">{model.passives}</p>
          </div>
        </div>
      </section>

      <section className="print-page print-sheet-page">
        <h2>Features and traits</h2>
        {model.features.length === 0 && <p className="print-muted">None recorded.</p>}
        {model.features.map((f, i) => (
          <p key={`${f.name}-${i}`}><strong>{f.name}.</strong> {f.text}</p>
        ))}
        <h2>Inventory</h2>
        <table className="print-table">
          <thead>
            <tr><th>Item</th><th>Qty</th><th>Weight</th></tr>
          </thead>
          <tbody>
            {model.inventory.map((it, i) => (
              <tr key={`${it.name}-${i}`}>
                <td>{it.equipped ? '● ' : ''}{it.name}</td>
                <td>{it.quantity}</td>
                <td>{it.weight} lb</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>Total weight</td><td>{model.totalWeight} lb</td></tr>
          </tfoot>
        </table>
        <p className="print-currency">
          {model.currency.map((c) => (
            <span key={c.label}><strong>{c.label}</strong> {c.value}</span>
          ))}
        </p>
      </section>

      {sc && (
        <section className="print-page print-sheet-page">
          <h2>Spellcasting</h2>
          <p>
            <strong>Ability:</strong> {sc.ability} • <strong>Save DC:</strong> {sc.saveDc} •{' '}
            <strong>Spell attack:</strong> {sc.attackBonus}
          </p>
          {sc.slots.length > 0 && (
            <p>
              <strong>Slots:</strong> {sc.slots.map((s) => `${s.label} ${s.current}/${s.max}`).join(' • ')}
            </p>
          )}
          {sc.levels.map((lv) => (
            <div key={lv.label} className="print-spell-level">
              <h3>{lv.label}</h3>
              <ul>
                {lv.spells.map((s) => (
                  <li key={s.name}>{s.prepared ? '●' : '○'} {s.name}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
