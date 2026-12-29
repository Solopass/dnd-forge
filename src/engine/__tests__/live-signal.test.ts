import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveLink, canCompress, decodeSignal, encodeSignal, extractLiveCode, fromBase64Url, readLiveFragment, slimSdp, toBase64Url } from '../live-signal';
import { INVITE_TTL_MS } from '../live-sync';
import { connect, FakeNetwork, flush, makeSeat } from './live-harness';

const SAMPLE_SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1 1 udp 2113937151 3f1c2a4b-9d3e-4c1a-8f77-0a1b2c3d4e5f.local 54321 typ host generation 0 network-cost 999',
  'a=candidate:2 1 udp 1677729535 203.0.113.7 54321 typ srflx raddr 0.0.0.0 rport 0 generation 0 network-cost 999',
  'a=candidate:3 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active generation 0 network-cost 999',
  'a=candidate:4 1 udp 2113937151 fe80::1c2:3ff:fe04:506 54322 typ host generation 0 network-cost 999',
  'a=ice-ufrag:AbCd',
  'a=ice-pwd:0123456789abcdefghijklmn',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('slimSdp', () => {
  it('drops the lines a data channel does not need and keeps what it does', () => {
    const slim = slimSdp(SAMPLE_SDP);
    expect(slim).not.toContain('ice-options');
    expect(slim).not.toContain('msid-semantic');
    expect(slim).not.toContain('extmap-allow-mixed');
    expect(slim).not.toContain('fe80::');
    expect(slim).not.toContain(' tcp ');
    for (const keep of ['a=fingerprint:sha-256', 'a=ice-ufrag:AbCd', 'a=ice-pwd:', 'a=setup:actpass', 'typ srflx', '.local 54321 typ host', 'webrtc-datachannel']) {
      expect(slim).toContain(keep);
    }
    expect(slim.endsWith('\r\n')).toBe(true);
    expect(slim.length).toBeLessThan(SAMPLE_SDP.length);
  });

  it('keeps TCP TURN relay candidates for restrictive networks', () => {
    const relayTcp = 'a=candidate:5 1 tcp 41885439 198.51.100.1 443 typ relay raddr 0.0.0.0 rport 0 tcptype active generation 0';
    const slim = slimSdp(SAMPLE_SDP + relayTcp + '\r\n');
    expect(slim).toContain(relayTcp);
    expect(slim).not.toContain('a=candidate:3 1 tcp');
  });
});

describe('signal codes', () => {
  const payload = { sdp: { type: 'offer' as const, sdp: SAMPLE_SDP }, senderId: 'peer-1', senderName: 'DM Host', inviteId: 'rtc-abc' };

  it('writes a short DFO2 code that reads back, and is much shorter than the old DFO1 code', async () => {
    expect(canCompress()).toBe(true);
    const code = await encodeSignal('invite', payload);
    expect(code.startsWith('DFO2:')).toBe(true);
    const old = 'DFO1:' + toBase64Url(JSON.stringify({ sdp: payload.sdp, senderId: 'peer-1', senderName: 'DM Host' }));
    expect(code.length).toBeLessThan(old.length * 0.7);
    const back = await decodeSignal('invite', code);
    expect(back.sdp.type).toBe('offer');
    expect(back.sdp.sdp).toBe(slimSdp(SAMPLE_SDP));
    expect(back.senderId).toBe('peer-1');
    expect(back.senderName).toBe('DM Host');
    expect(back.inviteId).toBe('rtc-abc');
  });

  it('falls back to an uncompressed DFO1 code without CompressionStream, and still reads DFO1 and DFO2', async () => {
    const short = await encodeSignal('invite', payload);
    vi.stubGlobal('CompressionStream', undefined);
    vi.stubGlobal('DecompressionStream', undefined);
    expect(canCompress()).toBe(false);
    const plain = await encodeSignal('reply', { ...payload, sdp: { type: 'answer', sdp: SAMPLE_SDP } });
    expect(plain.startsWith('DFA1:')).toBe(true);
    const back = await decodeSignal('reply', plain);
    expect(back.sdp.type).toBe('answer');
    expect(back.inviteId).toBe('rtc-abc');
    await expect(decodeSignal('invite', short)).rejects.toThrow(/short codes/);
    vi.unstubAllGlobals();
    expect((await decodeSignal('invite', short)).senderId).toBe('peer-1');
  });

  it('still accepts a code written by the old version (long-form DFO1 / DFA1)', async () => {
    const legacy = 'DFO1:' + toBase64Url(JSON.stringify({ sdp: { type: 'offer', sdp: SAMPLE_SDP }, senderId: 'old-host', senderName: 'Old DM' }));
    const back = await decodeSignal('invite', legacy);
    expect(back.senderId).toBe('old-host');
    expect(back.inviteId).toBeUndefined();
    const legacyReply = 'DFA1:' + toBase64Url(JSON.stringify({ sdp: { type: 'answer', sdp: SAMPLE_SDP }, senderId: 'p', senderName: 'Pat' }));
    expect((await decodeSignal('reply', legacyReply)).senderName).toBe('Pat');
  });

  it('gives plain-words errors for garbage, truncated or mismatched codes', async () => {
    await expect(decodeSignal('invite', 'hello')).rejects.toThrow(/Invalid/);
    await expect(decodeSignal('invite', 'DFO2:AAAA')).rejects.toThrow(/Invalid/);
    await expect(decodeSignal('invite', 'DFO1:' + toBase64Url('{"nope":1}'))).rejects.toThrow(/Invalid/);
    const reply = await encodeSignal('reply', { ...payload, sdp: { type: 'answer', sdp: SAMPLE_SDP } });
    await expect(decodeSignal('invite', reply)).rejects.toThrow(/not an invite/);
    const code = await encodeSignal('invite', payload);
    await expect(decodeSignal('invite', code.slice(0, 40))).rejects.toThrow(/Invalid/);
  });

  it('reads a code out of a link or a chat message', async () => {
    const code = await encodeSignal('invite', payload);
    const link = buildLiveLink('https://example.test/dnd-forge/#old', 'join', code);
    expect(link).toBe(`https://example.test/dnd-forge/#join=${code}`);
    expect((await decodeSignal('invite', link)).senderId).toBe('peer-1');
    expect((await decodeSignal('invite', `hey join me!\n${link}\nsee you at 8`)).senderId).toBe('peer-1');
  });
});

describe('pasted text and link fragments', () => {
  it('finds the right kind of code anywhere in the text', () => {
    expect(extractLiveCode('x DFO2:abc-_9 y')).toEqual({ kind: 'invite', code: 'DFO2:abc-_9' });
    expect(extractLiveCode('https://a.b/#reply=DFA2:xyz')).toEqual({ kind: 'reply', code: 'DFA2:xyz' });
    expect(extractLiveCode('DFC1:abc').kind).toBe('character');
    expect(extractLiveCode('nothing here')).toEqual({ kind: null, code: '' });
  });

  it('reads #join= and #reply= and ignores everything else', () => {
    expect(readLiveFragment('#join=DFO2:abc')).toEqual({ kind: 'invite', code: 'DFO2:abc' });
    expect(readLiveFragment('#reply=DFA1:abc')).toEqual({ kind: 'reply', code: 'DFA1:abc' });
    expect(readLiveFragment('#join=DFA2:abc')).toBeNull();
    expect(readLiveFragment('#char=DFC1:abc')).toBeNull();
    expect(readLiveFragment('')).toBeNull();
  });

  it('round-trips plain base64url text', () => {
    expect(fromBase64Url(toBase64Url('héllo ✓'))).toBe('héllo ✓');
  });
});

describe('several invites at once (step 7)', () => {
  it('lets the DM invite four players, then paste the replies in any order', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const players = ['Ann', 'Bob', 'Cy', 'Di'].map((n) => makeSeat(net, n, { playerId: `pl-${n}` }));
    const sessions = [host.session, ...players.map((p) => p.session)];
    try {
      const invites = [];
      for (const _p of players) invites.push(await host.session.createWebRtcInvite('DM'));
      expect(host.session.getState().invites.map((i) => [i.label, i.status])).toEqual([
        ['Player 1', 'waiting'],
        ['Player 2', 'waiting'],
        ['Player 3', 'waiting'],
        ['Player 4', 'waiting'],
      ]);
      const replies: string[] = [];
      for (const [i, p] of players.entries()) replies.push((await p.session.acceptWebRtcInvite(invites[i]?.inviteCode ?? '', p.name)).replyCode);
      for (const i of [2, 0, 3, 1]) await host.session.completeWebRtcReply(replies[i] ?? '');
      await flush();
      expect(host.session.getState().invites.every((x) => x.status === 'connected')).toBe(true);
      expect(host.peers.map((p) => p.name).sort()).toEqual(['Ann', 'Bob', 'Cy', 'Di']);
      expect(host.peers.every((p) => p.status === 'good')).toBe(true);
    } finally {
      sessions.forEach((s) => s.disconnect());
    }
  });

  it('expires a waiting invite after ten minutes and can dismiss it', async () => {
    vi.useFakeTimers();
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    try {
      const a = await host.session.createWebRtcInvite('DM');
      const b = await host.session.createWebRtcInvite('DM');
      vi.advanceTimersByTime(INVITE_TTL_MS + 1000);
      expect(host.session.getState().invites.map((i) => i.status)).toEqual(['expired', 'expired']);
      host.session.dismissInvite(a.peerId);
      expect(host.session.getState().invites.map((i) => i.peerId)).toEqual([b.peerId]);
      const ann = makeSeat(net, 'Ann');
      const reply = await ann.session.acceptWebRtcInvite(b.inviteCode, 'Ann').catch((e: Error) => e);
      // the fake link was closed on expiry, so the old invite can no longer be answered
      if (!(reply instanceof Error)) await expect(host.session.completeWebRtcReply(reply.replyCode)).rejects.toThrow(/No waiting invite/);
      ann.session.disconnect();
    } finally {
      host.session.disconnect();
    }
  });

  it('makes a rejoin invite for a lost seat, labelled with the player name', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const ann = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
    try {
      await connect(host, ann);
      const seatId = host.peers[0]?.seatId ?? '';
      net.all()[0]?.drop();
      await flush();
      const inv = await host.session.createWebRtcInvite('DM', { forSeatId: seatId });
      expect(inv.label).toBe('Rejoin: Ann');
      const ann2 = makeSeat(net, 'Ann', { playerId: 'pl-ann' });
      const { replyCode } = await ann2.session.acceptWebRtcInvite(inv.inviteCode, 'Ann');
      await host.session.completeWebRtcReply(replyCode);
      await flush();
      expect(host.peers).toHaveLength(1);
      expect(host.peers[0]?.seatId).toBe(seatId);
      expect(host.peers[0]?.status).toBe('good');
      ann2.session.disconnect();
    } finally {
      host.session.disconnect();
      ann.session.disconnect();
    }
  });

  it('refuses a reply that is not for any waiting invite, and a reply twice', async () => {
    const net = new FakeNetwork();
    const host = makeSeat(net, 'DM');
    const other = makeSeat(net, 'DM2');
    const ann = makeSeat(net, 'Ann');
    try {
      const inv = await host.session.createWebRtcInvite('DM');
      const foreign = await other.session.createWebRtcInvite('DM2');
      await host.session.createWebRtcInvite('DM'); // two waiting now
      const foreignReply = (await ann.session.acceptWebRtcInvite(foreign.inviteCode, 'Ann')).replyCode;
      await expect(host.session.completeWebRtcReply(foreignReply)).rejects.toThrow(/No waiting invite/);
      ann.session.disconnect();
      const ann2 = makeSeat(net, 'Ann');
      const reply = (await ann2.session.acceptWebRtcInvite(inv.inviteCode, 'Ann')).replyCode;
      await host.session.completeWebRtcReply(reply);
      await flush();
      await expect(host.session.completeWebRtcReply(reply)).rejects.toThrow(/already connected/);
      ann2.session.disconnect();
    } finally {
      host.session.disconnect();
      other.session.disconnect();
    }
  });
});
