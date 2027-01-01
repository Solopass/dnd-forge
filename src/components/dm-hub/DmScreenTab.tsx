import React, { useEffect, useState } from 'react';
import { DM_SCREEN_SECTIONS } from '../../engine/dm-tools';
import { bastionFacilityLimit, estimateScrollScribing, estimateTravelHours, getTravelPace, type TravelPace } from '../../engine/downtime-rules';
import { DmJargonGlossary, NewDmTip } from './NewDmTip';

interface DmScreenTabProps {
  campaignId?: string;
  onRollExpression: (label: string, expr: string) => void;
  onBuildStarterSession?: () => void;
}

export function DmScreenTab({ campaignId, onRollExpression, onBuildStarterSession }: DmScreenTabProps) {
  const [dmScreenFilter, setDmScreenFilter] = useState('');
  const [starterCreated, setStarterCreated] = useState(false);

  useEffect(() => {
    setStarterCreated(false);
  }, [campaignId]);
  const [travelMiles, setTravelMiles] = useState('24');
  const [travelPace, setTravelPace] = useState<TravelPace>('normal');
  const [scrollLevel, setScrollLevel] = useState('1');
  const [bastionLevel, setBastionLevel] = useState('5');
  const paceRule = getTravelPace(travelPace, '2024');
  const travelHrs = estimateTravelHours(Number.parseFloat(travelMiles) || 0, travelPace, '2024');
  const scrollCost = estimateScrollScribing(Number.parseInt(scrollLevel, 10) || 0, '2024');
  const bastionCount = bastionFacilityLimit(Number.parseInt(bastionLevel, 10) || 0);

  const filteredDmSections = DM_SCREEN_SECTIONS.filter((sec) => {
    const q = dmScreenFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      sec.title.toLowerCase().includes(q) ||
      sec.rows.some(
        (r) =>
          r.topic.toLowerCase().includes(q) ||
          r.rule.toLowerCase().includes(q) ||
          r.detail.toLowerCase().includes(q)
      )
    );
  });

  return (
    <div className="forge-stack">
      <input
        aria-label="Filter DM screen rules"
        type="text"
        className="forge-input"
        placeholder="Filter DM Screen (cover, light, travel, DC, damage)..."
        value={dmScreenFilter}
        onChange={(e) => setDmScreenFilter(e.target.value)}
      />
      <NewDmTip tipKey="dmscreen" title="What do I do next?">
        Skim the quick-start card below, or click <strong>Build My First Session</strong> to create a ready-to-run town, two NPCs, a quest hook, and a balanced opening fight.
      </NewDmTip>
      <details className="card forge-stack" data-testid="new-dm-quickstart">
        <summary className="forge-section-label mb-0">
          FIRST-TIME DM QUICK-START (NEW TO DMING?)
        </summary>
        <div className="forge-stack gap-2 text-sm">
          <div>
            <strong>1. Before the game (5 min):</strong> Pick 1 location, 2 NPCs, 1 simple goal (a hook), and 1 easy-to-medium fight. You do not need to prep every room.
          </div>
          <div>
            <strong>2. Running a scene:</strong> Describe what the players see, then ask <em>&ldquo;What do you do?&rdquo;</em> Only ask for a dice roll when failure would be interesting or change the story.
          </div>
          <div>
            <strong>3. Running a fight:</strong> Roll initiative, go down the turn order, and keep monsters simple (attack the closest hero, flee if badly hurt). Let players narrate big crits and final blows.
          </div>
          <div>
            <strong>4. Wrapping up:</strong> Jot 2–3 bullet notes or click <strong>Download Recap</strong> in Replay so next session starts smoothly.
          </div>
          <div className="forge-row-between wrap gap-2">
            <span className="forge-muted">
              <strong>Quick DC rule of thumb:</strong> Easy <strong>10</strong> · Medium <strong>15</strong> · Hard <strong>20</strong> · Very Hard <strong>25</strong>
            </span>
            <div className="forge-row wrap gap-2">
              {onBuildStarterSession && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    onBuildStarterSession();
                    setStarterCreated(true);
                  }}
                >
                  Build My First Session
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onRollExpression('DM Quick Check (d20)', '1d20')}
              >
                Roll Quick d20
              </button>
            </div>
          </div>
          {starterCreated && (
            <div className="text-sm forge-muted" role="status">
              Added 1 location, 2 NPCs, and 1 quest hook to your Binder, and staged the opening encounter.
            </div>
          )}
        </div>
      </details>
      <DmJargonGlossary />
      <details className="card forge-stack">
        <summary className="forge-section-label mb-0">
          TRAVEL, SCROLL SCRIBING &amp; 2024 BASTION CALCULATOR
        </summary>
        <div className="forge-row wrap gap-2">
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Miles:</span>
            <input
              aria-label="Travel miles"
              type="number"
              className="forge-input tabular dm-hub__input-3"
              value={travelMiles}
              onChange={(e) => setTravelMiles(e.target.value)}
            />
          </label>
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Pace:</span>
            <select
              aria-label="Travel pace"
              className="forge-input"
              value={travelPace}
              onChange={(e) => setTravelPace(e.target.value as TravelPace)}
            >
              <option value="fast">Fast (4 mph)</option>
              <option value="normal">Normal (3 mph)</option>
              <option value="slow">Slow (2 mph)</option>
            </select>
          </label>
          <span className="text-sm tabular">
            <strong>{travelHrs} hr</strong> ({paceRule.milesPerDay} mi/day) — {paceRule.effect}
          </span>
        </div>
        <div className="forge-row wrap gap-2">
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Scroll lvl:</span>
            <input
              aria-label="Scroll level"
              type="number"
              min={0}
              max={9}
              className="forge-input tabular dm-hub__input-3"
              value={scrollLevel}
              onChange={(e) => setScrollLevel(e.target.value)}
            />
          </label>
          <span className="text-sm tabular">
            <strong>{scrollCost.costGp} gp</strong>, {scrollCost.days} day{scrollCost.days === 1 ? '' : 's'}
          </span>
          <label className="forge-row gap-2 text-sm">
            <span className="forge-muted">Bastion PC lvl:</span>
            <input
              aria-label="Bastion character level"
              type="number"
              min={1}
              max={20}
              className="forge-input tabular dm-hub__input-3"
              value={bastionLevel}
              onChange={(e) => setBastionLevel(e.target.value)}
            />
          </label>
          <span className="text-sm tabular">
            <strong>{bastionCount}</strong> special facilit{bastionCount === 1 ? 'y' : 'ies'}
          </span>
        </div>
      </details>
      <section className="dm-accordion" aria-label="DM Screen reference tables">
        {filteredDmSections.map((sec, sIdx) => (
          <details key={sec.id} open={sIdx === 0 || Boolean(dmScreenFilter.trim())}>
            <summary>
              <span>{sec.title}</span>
            </summary>
            <div className="dm-hub__stack">
              <div tabIndex={0} role="region" aria-labelledby={`${sec.id}-cap`} className="table-wrapper">
                <table
                  className="dm-table"
                  style={
                    {
                      '--label-2': JSON.stringify(sec.headers[1]),
                      '--label-3': JSON.stringify(sec.headers[2]),
                    } as React.CSSProperties
                  }
                >
                  <caption id={`${sec.id}-cap`} className="sr-only">
                    {sec.caption}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{sec.headers[0]}</th>
                      <th scope="col">{sec.headers[1]}</th>
                      <th scope="col">{sec.headers[2]}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sec.rows.map((row, rIdx) => (
                      <tr key={`${sec.id}-${row.topic}-${rIdx}`}>
                        <th scope="row">{row.topic}</th>
                        <td className="tabular">
                          {row.diceExpr ? (
                            <button
                              type="button"
                              className="inline-tag-btn"
                              onClick={() => onRollExpression(row.topic, row.diceExpr!)}
                            >
                              {row.rule}
                            </button>
                          ) : (
                            row.rule
                          )}
                        </td>
                        <td>{row.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
