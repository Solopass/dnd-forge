// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { LiveTableModal } from '../LiveTableModal';
import { AiProposalsStrip } from '../AiProposalsStrip';
import type { AiProposalEntry, LivePeerInfo } from '../../engine/live-sync';
import { SEED_CHARACTER } from '../../state/seed';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();
afterEach(cleanup);

const bot: LivePeerInfo = { id: 'pl-bot', name: 'Bot', transport: 'webrtc', status: 'good', seatId: 'pl-bot', claimedTokenId: null, client: 'cli', aiMode: 'approve' };
const ann: LivePeerInfo = { id: 'pl-ann', name: 'Ann', transport: 'webrtc', status: 'good', seatId: 'pl-ann', claimedTokenId: null };

function modal(onSetAiMode: (seatId: string, mode: string) => void) {
  return (
    <LiveTableModal
      isOpen
      onClose={() => {}}
      activeCharacter={SEED_CHARACTER}
      liveStatus={{ role: 'host', roomCode: '', peers: [bot, ann], invites: [], failed: false }}
      onHostLocalRoom={(c) => c ?? ''}
      onJoinLocalRoom={(c) => c}
      onCreateWebRtcInvite={async () => ({ peerId: 'p', inviteCode: 'DFO2:abc', label: 'Player 1' })}
      onAcceptWebRtcInvite={async () => ({ peerId: 'p', replyCode: 'DFA2:xyz' })}
      onCompleteWebRtcReply={async () => ({ peerId: 'p', name: 'Ann' })}
      onDisconnect={() => {}}
      onPushEncounter={() => {}}
      onShareCharacterToPeers={() => {}}
      onImportCharacter={async () => {}}
      onSetAiMode={onSetAiMode}
      onLog={() => {}}
    />
  );
}

describe('AI seat controls', () => {
  it('shows the robot and a mode select for a cli seat only, and sends the chosen mode', () => {
    const onSet = vi.fn();
    render(modal(onSet));
    expect(screen.getAllByLabelText('AI player')).toHaveLength(1);
    const select = screen.getByLabelText('AI mode for Bot') as HTMLSelectElement;
    expect(select.value).toBe('approve');
    expect(screen.queryByLabelText('AI mode for Ann')).toBeNull();
    fireEvent.change(select, { target: { value: 'auto' } });
    expect(onSet).toHaveBeenCalledWith('pl-bot', 'auto');
  });
});

describe('AI proposals strip', () => {
  const entry: AiProposalEntry = {
    proposalId: 'pr-1', seatId: 'pl-bot', name: 'Bot', summary: 'Attack the goblin with the bow',
    action: { type: 'activity', activityId: 'bow', targetId: 'gob-1', move: { x: 3, y: 4 } }, round: 1, turnIndex: 0,
  };

  it('renders nothing when empty', () => {
    const { container } = render(<AiProposalsStrip proposals={[]} combatants={[]} onDecide={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the summary and answers Approve and Reject', () => {
    const onDecide = vi.fn();
    render(<AiProposalsStrip proposals={[entry]} combatants={[]} onDecide={onDecide} />);
    const strip = screen.getByLabelText('AI proposals');
    expect(within(strip).getByText('Attack the goblin with the bow')).toBeTruthy();
    expect(within(strip).getByText(/Move to 3, 4/)).toBeTruthy();
    fireEvent.click(within(strip).getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(strip).getByRole('button', { name: 'Reject' }));
    expect(onDecide).toHaveBeenNthCalledWith(1, 'pr-1', true);
    expect(onDecide).toHaveBeenNthCalledWith(2, 'pr-1', false);
  });
});
