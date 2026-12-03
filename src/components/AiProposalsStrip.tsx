import type { AiProposalEntry } from '../engine/live-sync';
import type { CombatantNode } from '../types/combat';

interface AiProposalsStripProps {
  proposals: AiProposalEntry[];
  combatants: CombatantNode[];
  onDecide: (proposalId: string, approved: boolean) => void;
}

/** What an AI seat wants to do this turn; the DM approves or rejects. Renders nothing when nothing waits. */
export function AiProposalsStrip({ proposals, combatants, onDecide }: AiProposalsStripProps) {
  if (proposals.length === 0) return null;
  const nameOf = (id: string) => combatants.find((c) => c.id === id)?.name ?? id;
  return (
    <section className="card forge-stack ai-proposals" aria-label="AI proposals">
      <div className="forge-section-label">AI proposals</div>
      {proposals.map((p) => (
        <div key={`${p.seatId}:${p.proposalId}`} className="ai-proposals__item forge-row-between">
          <div className="ai-proposals__text">
            <strong>
              <span role="img" aria-label="AI player">
                🤖
              </span>{' '}
              {p.name}
            </strong>
            <div>{p.summary}</div>
            {(p.action.targetId || p.action.move) && (
              <div className="forge-muted tabular">
                {p.action.targetId ? `Target: ${nameOf(p.action.targetId)}` : ''}
                {p.action.targetId && p.action.move ? ' · ' : ''}
                {p.action.move ? `Move to ${p.action.move.x}, ${p.action.move.y}` : ''}
              </div>
            )}
          </div>
          <div className="forge-row">
            <button type="button" className="btn btn-primary" onClick={() => onDecide(p.proposalId, true)}>
              Approve
            </button>
            <button type="button" className="btn" onClick={() => onDecide(p.proposalId, false)}>
              Reject
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
