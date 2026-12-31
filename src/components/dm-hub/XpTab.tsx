import React, { useState } from 'react';
import type { RawCharacterState } from '../../types/character';
import { getXpForNextLevel } from '../../engine/dm-tools';

interface XpTabProps {
  characterList: RawCharacterState[];
  encounterRawXp: number;
  partyXpTotal: number;
  onAwardXp: (amount: number) => Promise<void>;
  onMilestoneLevelUp: () => Promise<void>;
}

export function XpTab({
  characterList,
  encounterRawXp,
  partyXpTotal,
  onAwardXp,
  onMilestoneLevelUp,
}: XpTabProps) {
  const [customXp, setCustomXp] = useState<string | null>(null);
  const [confirmMilestone, setConfirmMilestone] = useState(false);

  const xpAmountText = customXp ?? String(encounterRawXp);
  const xpAmount = Math.max(0, Number.parseInt(xpAmountText, 10) || 0);
  const xpPerPc = Math.floor(xpAmount / Math.max(1, characterList.length));

  return (
    <div className="forge-stack">
      <div className="card forge-grid-2 dm-hub__card-2">
        <div className="forge-stack">
          <div className="forge-section-label">PARTY XP &amp; MILESTONE AWARDS</div>
          <div className="forge-muted tabular">
            Current Encounter Total: <strong>{encounterRawXp.toLocaleString()} XP</strong> ({Math.floor(encounterRawXp / Math.max(1, characterList.length)).toLocaleString()} XP per PC) • Campaign XP Earned: {partyXpTotal.toLocaleString()}
          </div>
          <div className="forge-row wrap">
            <label className="forge-muted" htmlFor="dm-xp-amount">
              XP to award (starts at the encounter total; edit it for a custom amount)
            </label>
            <input
              id="dm-xp-amount"
              type="number"
              min={0}
              className="forge-input tabular dm-hub__input-11"
              value={xpAmountText}
              onChange={(e) => setCustomXp(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={xpAmount <= 0}
              onClick={() => void onAwardXp(xpAmount)}
            >
              Award {xpAmount.toLocaleString()} XP to the party ({xpPerPc.toLocaleString()} each)
            </button>
            {customXp !== null && (
              <button type="button" className="btn" onClick={() => setCustomXp(null)}>
                Use encounter total ({encounterRawXp.toLocaleString()})
              </button>
            )}
          </div>
        </div>

        <div className="forge-stack">
          <div className="forge-section-label">MILESTONE LEVEL PROGRESSION</div>
          {!confirmMilestone ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setConfirmMilestone(true)}
            >
              Milestone Level-Up (+1 All PCs)
            </button>
          ) : (
            <div className="forge-row wrap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await onMilestoneLevelUp();
                  } finally {
                    setConfirmMilestone(false);
                  }
                }}
              >
                Confirm +1 Level for {characterList.length} PC(s)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmMilestone(false)}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div tabIndex={0} role="region" aria-labelledby="party-xp-cap" className="table-wrapper">
          <table className="dm-table" style={{ '--label-2': '"Class"', '--label-3': '"XP"', '--label-4': '"Next Level"' } as React.CSSProperties}>
            <caption id="party-xp-cap" className="sr-only">Party character XP roster</caption>
            <thead>
              <tr>
                <th scope="col">Character</th>
                <th scope="col">Class &amp; Level</th>
                <th scope="col">Current XP</th>
                <th scope="col">Next Level Threshold</th>
              </tr>
            </thead>
            <tbody>
              {characterList.map((ch) => {
                const totalLvl = ch.classes.reduce((s, cl) => s + cl.level, 0);
                const curXp = ch.xp ?? 0;
                const nextXp = getXpForNextLevel(totalLvl);
                const ready = nextXp !== null && curXp >= nextXp;
                return (
                  <tr key={ch.id}>
                    <th scope="row">{ch.name}</th>
                    <td>{ch.classes.map((cl) => `${cl.className} ${cl.level}`).join(' / ')}</td>
                    <td className="tabular">{curXp.toLocaleString()} XP</td>
                    <td className="tabular">
                      {nextXp === null ? 'Max Level (20)' : `${nextXp.toLocaleString()} XP`}
                      {ready && <span className="turn-badge">READY TO LEVEL!</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
