import type { AppSectionProps } from '../app/types';

export function PrintSessionPacket({ store, ui }: AppSectionProps) {
  const { charLevel, classSummary } = ui;
  const sheet = store.resolvedSheet;
  const prof = store.rawChar.structuredProficiencies;
  const profLine = prof
    ? [
        prof.armor.length ? `Armor (${prof.armor.join(', ')})` : '',
        prof.weapons.length ? `Weapons (${prof.weapons.join(', ')})` : '',
        prof.tools.length ? `Tools (${prof.tools.join(', ')})` : '',
        prof.languages.length ? `Languages (${prof.languages.join(', ')})` : '',
      ]
        .filter(Boolean)
        .join(' • ')
    : '';
  const d = store.rawChar.details;
  const detailLine = d
    ? [
        d.alignment,
        d.traits ? `Traits: ${d.traits}` : '',
        d.ideals ? `Ideals: ${d.ideals}` : '',
        d.bonds ? `Bonds: ${d.bonds}` : '',
        d.flaws ? `Flaws: ${d.flaws}` : '',
      ]
        .filter(Boolean)
        .join(' • ')
    : '';
  return (
    <section className="print-page print-packet">
      <h1>{store.campaign.name} — Session Prep Packet</h1>
      <p>
        Setting: {store.campaign.setting} • Day {store.campaign.clock.day},{' '}
        {String(store.campaign.clock.hour).padStart(2, '0')}:{String(store.campaign.clock.minute).padStart(2, '0')} (
        {store.campaign.clock.weather})
      </p>
      <h2>Active Character: {store.rawChar.name}</h2>
      <p>
        {store.rawChar.species} • {classSummary} • Lvl {charLevel} • AC {sheet.ac.final} • HP {sheet.hp.current}/
        {sheet.hp.max} • Walk {sheet.speeds.walk}ft
        {sheet.speeds.fly > 0 ? `, Fly ${sheet.speeds.fly}ft` : ''}
        {sheet.speeds.swim > 0 ? `, Swim ${sheet.speeds.swim}ft` : ''}
        {sheet.senses.darkvision > 0 ? ` • Darkvision ${sheet.senses.darkvision}ft` : ''}
      </p>
      {profLine && <p><strong>Proficiencies:</strong> {profLine}</p>}
      {detailLine && <p>{detailLine}</p>}
      <h2>Campaign Binder ({store.campaign.entries.length} Entries)</h2>
      {store.campaign.entries.map((entry) => (
        <div key={entry.id} className="print-entry">
          <strong>[{entry.category.toUpperCase()}] {entry.title}</strong> — {entry.summary}
          <div className="pre-wrap">{entry.body}</div>
        </div>
      ))}
      <h2>Active Encounter: {store.encounter.name} (Round {store.encounter.round})</h2>
      <ul>
        {store.encounter.combatants.map((c) => (
          <li key={c.id}>
            {c.name} — Init {c.initiative}, AC {c.ac}, HP {c.hp.current}/{c.hp.max}
          </li>
        ))}
      </ul>
    </section>
  );
}
