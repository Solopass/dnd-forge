import React, { useState } from 'react';
import { DM_SCREEN_SECTIONS } from '../../engine/dm-tools';

interface DmScreenTabProps {
  onRollExpression: (label: string, expr: string) => void;
}

export function DmScreenTab({ onRollExpression }: DmScreenTabProps) {
  const [dmScreenFilter, setDmScreenFilter] = useState('');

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
                    {sec.rows.map((row) => (
                      <tr key={row.topic}>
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
