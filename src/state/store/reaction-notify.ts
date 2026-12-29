import type { CombatReactionEvent, ReactionPrompt } from '../../engine/reactions';
import type { LiveTableSession } from '../../engine/live-sync';

/** Sets up a Live Table `seat_notice` to the player holding `tokenId` when a reaction prompt fires. */
export function notifyReactionSeatNotice(
  session: LiveTableSession | null | undefined,
  tokenId: string,
  event: CombatReactionEvent,
  prompts: readonly ReactionPrompt[]
): void {
  if (!session || session.getState().role !== 'host' || prompts.length === 0) return;
  const seatId = session.holderOfToken(tokenId);
  if (!seatId) return;
  const label = event.replace(/_/g, ' ');
  session.sendTo(seatId, {
    type: 'seat_notice',
    senderId: session.senderId,
    to: seatId,
    code: 'reaction_prompt',
    message: `Reaction Trigger (${label}): ${prompts.map((p) => p.activity.name).join(', ')}`,
  });
}
