// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LiveTableModal } from '../LiveTableModal';
import type { LiveInviteInfo, LivePeerInfo, LiveTableRole } from '../../engine/live-sync';
import { SEED_CHARACTER } from '../../state/seed';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

type Props = Partial<React.ComponentProps<typeof LiveTableModal>>;

function modal(props: Props = {}, status: { role?: LiveTableRole; peers?: LivePeerInfo[]; invites?: LiveInviteInfo[]; failed?: boolean } = {}) {
  return (
    <LiveTableModal
      isOpen
      onClose={() => {}}
      activeCharacter={SEED_CHARACTER}
      liveStatus={{ role: status.role ?? 'idle', roomCode: '', peers: status.peers ?? [], invites: status.invites ?? [], failed: status.failed ?? false }}
      onHostLocalRoom={(c) => c ?? ''}
      onJoinLocalRoom={(c) => c}
      onCreateWebRtcInvite={async () => ({ peerId: 'p', inviteCode: 'DFO2:abc', label: 'Player 1' })}
      onAcceptWebRtcInvite={async () => ({ peerId: 'p', replyCode: 'DFA2:xyz' })}
      onCompleteWebRtcReply={async () => ({ peerId: 'p', name: 'Ann' })}
      onDisconnect={() => {}}
      onPushEncounter={() => {}}
      onShareCharacterToPeers={() => {}}
      onImportCharacter={async () => {}}
      onLog={() => {}}
      {...props}
    />
  );
}

const invite: LiveInviteInfo = { peerId: 'rtc-1', code: 'DFO2:abc-123', label: 'Player 1', status: 'waiting', createdAt: 0, expiresAt: Date.now() + 600_000 };

describe('Live Table dialog: copy-paste joining', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('creates an invite with one click and lists it with Copy buttons and its code', async () => {
    const onCreate = vi.fn(async () => ({ peerId: 'rtc-1', inviteCode: 'DFO2:abc-123', label: 'Player 1' }));
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    const view = render(modal({ onCreateWebRtcInvite: onCreate }));
    fireEvent.click(screen.getByRole('button', { name: 'Invite a player' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    view.rerender(modal({ onCreateWebRtcInvite: onCreate }, { role: 'host', invites: [invite] }));
    expect(screen.getByText('Player 1')).toBeTruthy();
    expect(screen.getByText(/Waiting for the reply/)).toBeTruthy();
    expect((screen.getByLabelText('Invite code for Player 1') as HTMLTextAreaElement).value).toBe('DFO2:abc-123');
    fireEvent.click(screen.getByRole('button', { name: 'Copy invite link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toMatch(/#join=DFO2:abc-123$/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy invite code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect((writeText.mock.calls[1] as unknown[])[0]).toBe('DFO2:abc-123');
  });

  it('links a player as soon as a reply is pasted, even inside a chat message or link', async () => {
    const onReply = vi.fn(async () => ({ peerId: 'rtc-1', name: 'Ann' }));
    render(modal({ onCompleteWebRtcReply: onReply }, { role: 'host', invites: [invite] }));
    fireEvent.change(screen.getByLabelText("Paste a player's reply"), {
      target: { value: 'here you go https://x.test/dnd-forge/#reply=DFA2:reply-code_9 thanks' },
    });
    await waitFor(() => expect(onReply).toHaveBeenCalledWith('DFA2:reply-code_9'));
    await waitFor(() => expect(screen.getByText(/Linked Ann/)).toBeTruthy());
  });

  it('does not link when an invite is pasted in the reply box, and says why', () => {
    const onReply = vi.fn(async () => ({ peerId: 'p', name: 'x' }));
    render(modal({ onCompleteWebRtcReply: onReply }, { role: 'host' }));
    fireEvent.change(screen.getByLabelText("Paste a player's reply"), { target: { value: 'DFO2:abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Link player' }));
    expect(onReply).not.toHaveBeenCalled();
    expect(screen.getByText(/That is an invite, not a reply/)).toBeTruthy();
  });

  it('shows the error when a reply does not match any invite', async () => {
    const onReply = vi.fn(async () => {
      throw new Error('No waiting invite matches this reply.');
    });
    render(modal({ onCompleteWebRtcReply: onReply }, { role: 'host' }));
    fireEvent.change(screen.getByLabelText("Paste a player's reply"), { target: { value: 'DFA2:nope' } });
    await waitFor(() => expect(screen.getByText(/No waiting invite matches/)).toBeTruthy());
  });

  it('lets a player paste the invite, join, and copy the reply link or code', async () => {
    const onAccept = vi.fn(async () => ({ peerId: 'p', replyCode: 'DFA2:my-reply' }));
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(modal({ onAcceptWebRtcInvite: onAccept }));
    const join = screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement;
    expect(join.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Paste the DM's invite"), { target: { value: 'https://x.test/#join=DFO2:inv-1' } });
    expect(join.disabled).toBe(false);
    fireEvent.click(join);
    await waitFor(() => expect(onAccept).toHaveBeenCalledWith('DFO2:inv-1'));
    expect((await screen.findByLabelText('Your reply code') as HTMLTextAreaElement).value).toBe('DFA2:my-reply');
    fireEvent.click(screen.getByRole('button', { name: 'Copy reply link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String((writeText.mock.calls[0] as unknown[])[0])).toMatch(/#reply=DFA2:my-reply$/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy reply code' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
  });

  it('pre-fills the invite box from a join link and tells the app it was used', () => {
    const handled = vi.fn();
    render(modal({ incomingCode: { kind: 'invite', code: 'DFO2:from-link' }, onIncomingCodeHandled: handled }));
    expect((screen.getByLabelText("Paste the DM's invite") as HTMLTextAreaElement).value).toBe('DFO2:from-link');
    expect(handled).toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('lists each player with a status, and offers a rejoin invite for a lost seat', async () => {
    const onRejoin = vi.fn(async () => ({ peerId: 'r', inviteCode: 'DFO2:r', label: 'Rejoin: Bob' }));
    const peers: LivePeerInfo[] = [
      { id: 's1', seatId: 's1', name: 'Ann', transport: 'webrtc', status: 'good', rttMs: 42 },
      { id: 's2', seatId: 's2', name: 'Bob', transport: 'webrtc', status: 'lost' },
      { id: 's3', seatId: 's3', name: 'Cy', transport: 'webrtc', status: 'slow', rttMs: 1200 },
    ];
    render(modal({ onCreateRejoinInvite: onRejoin }, { role: 'host', peers }));
    const list = screen.getByLabelText('Players');
    expect(list.textContent).toContain('Ann');
    expect(list.textContent).toContain('Connected (42 ms)');
    expect(list.textContent).toContain('Lost: send a rejoin invite');
    expect(list.textContent).toContain('Slow connection (1200 ms)');
    expect(screen.getByText('Connected peers: 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rejoin invite' }));
    await waitFor(() => expect(onRejoin).toHaveBeenCalledWith('s2'));
  });

  it('shows the route each player is on', () => {
    const peers: LivePeerInfo[] = [
      { id: 's1', seatId: 's1', name: 'Ann', transport: 'webrtc', status: 'good', rttMs: 20, path: 'same-network' },
      { id: 's2', seatId: 's2', name: 'Bob', transport: 'webrtc', status: 'good', rttMs: 90, path: 'relayed' },
      { id: 's3', seatId: 's3', name: 'Cy', transport: 'webrtc', status: 'good', path: 'direct' },
    ];
    render(modal({}, { role: 'host', peers }));
    const text = screen.getByLabelText('Players').textContent ?? '';
    expect(text).toContain('Connected (20 ms), same network');
    expect(text).toContain('Connected (90 ms), relayed through a TURN server');
    expect(text).toContain('Connected, direct over the internet');
  });

  it('explains a failed connection in plain words and points at the TURN settings', () => {
    render(modal({}, { role: 'host', failed: true }));
    expect(screen.getByRole('alert').textContent).toMatch(/same Wi-Fi.*hotspot.*TURN server/);
  });

  it('saves and removes a TURN server, keeping the password out of the page', () => {
    const onSave = vi.fn(() => null);
    const onClear = vi.fn();
    const view = render(modal({ onSaveTurn: onSave, onClearTurn: onClear }));
    fireEvent.change(screen.getByLabelText('TURN server address'), { target: { value: 'turn:relay.example.com:3478' } });
    fireEvent.change(screen.getByLabelText('TURN user name'), { target: { value: 'me' } });
    fireEvent.change(screen.getByLabelText('TURN password'), { target: { value: 'pw' } });
    expect((screen.getByLabelText('TURN password') as HTMLInputElement).type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Save TURN server' }));
    expect(onSave).toHaveBeenCalledWith('turn:relay.example.com:3478', 'me', 'pw');
    expect(screen.getByText('Saved. New invites will use it.')).toBeTruthy();
    expect((screen.getByLabelText('TURN password') as HTMLInputElement).value).toBe('');
    view.rerender(modal({ onSaveTurn: onSave, onClearTurn: onClear, turn: { url: 'turn:relay.example.com:3478', username: 'me', hasCredential: true } }));
    expect((screen.getByLabelText('TURN password') as HTMLInputElement).placeholder).toMatch(/saved/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove TURN server' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('shows the error when the TURN address is not valid', () => {
    const onSave = vi.fn(() => 'The TURN address must start with turn: or turns:.');
    render(modal({ onSaveTurn: onSave }));
    fireEvent.click(screen.getByRole('button', { name: 'Save TURN server' }));
    expect(screen.getByText(/must start with turn:/)).toBeTruthy();
  });

  it('lets the DM remove a player after a confirm step, and shows which token each player claimed', () => {
    const onKick = vi.fn();
    const peers: LivePeerInfo[] = [
      { id: 's1', seatId: 's1', name: 'Ann', transport: 'webrtc', status: 'good', claimedTokenId: 'pc-1' },
      { id: 's2', seatId: 's2', name: 'Bob', transport: 'webrtc', status: 'good' },
    ];
    render(modal({ onKickPlayer: onKick, pcTokens: [{ id: 'pc-1', name: 'Aria the Bold' }] }, { role: 'host', peers }));
    expect(screen.getByText('token: Aria the Bold')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from table' })[0] as HTMLElement);
    expect(onKick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('button', { name: 'Confirm remove Ann' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from table' })[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove Ann' }));
    expect(onKick).toHaveBeenCalledWith('s1');
  });

  it('does not offer to remove players when you are not the host', () => {
    const peers: LivePeerInfo[] = [{ id: 'l1', name: 'DM', transport: 'webrtc', status: 'good' }];
    render(modal({ onKickPlayer: vi.fn() }, { role: 'player', peers }));
    expect(screen.queryByRole('button', { name: 'Remove from table' })).toBeNull();
  });

  it('remembers the last role and name and reopens with the player side first', () => {
    const view = render(modal());
    expect(screen.queryByText(/Last time:/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Paste the DM's invite"), { target: { value: 'DFO2:abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    return waitFor(() => expect(localStorage.getItem('dnd-forge-live-table-last')).toContain('"player"')).then(() => {
      view.unmount();
      render(modal());
      expect(screen.getByText(/Last time: you joined as/)).toBeTruthy();
      expect(screen.getByText('JOIN A TABLE (PLAYER)').parentElement?.className).toContain('live-order-first');
    });
  });

  it('hides dead copy controls, offers one-click New invite, and clears multiple dead invites', async () => {
    const onCreate = vi.fn(async () => ({ peerId: 'rtc-new', inviteCode: 'DFO2:new' }));
    const onDismiss = vi.fn();
    const dead1: LiveInviteInfo = { peerId: 'rtc-old-1', code: 'DFO2:old1', label: 'Player 1', status: 'expired', createdAt: 0, expiresAt: 0 };
    const dead2: LiveInviteInfo = { peerId: 'rtc-old-2', code: 'DFO2:old2', label: 'Player 2', status: 'failed', createdAt: 0, expiresAt: 0 };
    render(modal({ onCreateWebRtcInvite: onCreate, onDismissInvite: onDismiss }, { role: 'host', invites: [dead1, dead2] }));

    expect(screen.queryByRole('button', { name: 'Copy invite link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy invite code' })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: 'New invite' })[0] as HTMLElement);
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onDismiss).toHaveBeenCalledWith('rtc-old-1'));

    fireEvent.click(screen.getByRole('button', { name: 'Clear dead invites' }));
    expect(onDismiss).toHaveBeenCalledWith('rtc-old-2');
  });

  it('keeps the dead invite card if creating a replacement invite fails', async () => {
    const onCreate = vi.fn(async () => {
      throw new Error('WebRTC unavailable');
    });
    const onDismiss = vi.fn();
    const onLog = vi.fn();
    const dead: LiveInviteInfo = { peerId: 'rtc-dead', code: 'DFO2:old', label: 'Player 1', status: 'failed', createdAt: 0, expiresAt: 0 };
    render(modal({ onCreateWebRtcInvite: onCreate, onDismissInvite: onDismiss, onLog }, { role: 'host', invites: [dead] }));

    fireEvent.click(screen.getByRole('button', { name: 'New invite' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(onLog).toHaveBeenCalledWith('WebRTC error: WebRTC unavailable', 'warn');
  });

  it('disables New invite while a replacement invite is being created', async () => {
    let resolveInvite!: (v: { peerId: string; inviteCode: string }) => void;
    const onCreate = vi.fn(
      () => new Promise<{ peerId: string; inviteCode: string }>((res) => { resolveInvite = res; })
    );
    const onDismiss = vi.fn();
    const dead: LiveInviteInfo = { peerId: 'rtc-slow', code: 'DFO2:old', label: 'Player 1', status: 'expired', createdAt: 0, expiresAt: 0 };
    render(modal({ onCreateWebRtcInvite: onCreate, onDismissInvite: onDismiss }, { role: 'host', invites: [dead] }));

    const btn = screen.getByRole('button', { name: 'New invite' });
    fireEvent.click(btn);
    fireEvent.click(screen.getByRole('button', { name: 'Creating...' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Creating...' }) as HTMLButtonElement).disabled).toBe(true);

    resolveInvite({ peerId: 'rtc-fresh', inviteCode: 'DFO2:fresh' });
    await waitFor(() => expect(onDismiss).toHaveBeenCalledWith('rtc-slow'));
  });
});

