import { useEffect, useRef, useState } from 'react';
import {
  decodeCharacterShareCode,
  encodeCharacterShareCode,
  generateRoomCode,
  type AiMode,
  LiveInviteInfo,
  LivePeerInfo,
  LiveTableRole,
} from '../engine/live-sync';
import { buildLiveLink, extractLiveCode } from '../engine/live-signal';
import { describeLiveFailure } from '../engine/live-transport';
import {
  fetchSignalFromRelay,
  publishSignalToRelay,
  readRelayUrl,
  sanitizeRoomCode,
  saveRelayUrl,
} from '../engine/signaling-relay';
import { peerStatusText } from './liveTableText';
import { RawCharacterState } from '../types/character';
import { ModalDialog } from './ModalDialog';
import { generateQrMatrix } from '../engine/qr-svg';
import { QrCodeSvg } from './QrCodeSvg';

type LiveTab = 'local' | 'webrtc' | 'share';
export const LIVE_TAB_STORAGE_KEY = 'dnd-forge-live-table-tab';
export const LIVE_LAST_STORAGE_KEY = 'dnd-forge-live-table-last';

interface LastLive {
  role: 'host' | 'player';
  name: string;
}

/** What this browser did last time (host or player, as whom), so the dialog reopens on the right side. */
function readLastLive(): LastLive | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(LIVE_LAST_STORAGE_KEY) ?? 'null');
    if (typeof v === 'object' && v !== null) {
      const { role, name } = v as Record<string, unknown>;
      if ((role === 'host' || role === 'player') && typeof name === 'string') return { role, name: name.slice(0, 80) };
    }
  } catch {
    // best effort
  }
  return null;
}

/** Cross-device (WebRTC) is the default: laptops at a table are on different devices. */
function readStoredLiveTab(): LiveTab {
  try {
    const v = localStorage.getItem(LIVE_TAB_STORAGE_KEY);
    if (v === 'local' || v === 'webrtc' || v === 'share') return v;
  } catch {
    // best effort: fall back to the default
  }
  return 'webrtc';
}

interface LiveTableModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCharacter: RawCharacterState;
  liveStatus: {
    role: LiveTableRole;
    roomCode: string;
    peers: LivePeerInfo[];
    invites?: LiveInviteInfo[];
    failed?: boolean;
  };
  onHostLocalRoom: (roomCode?: string) => string;
  onJoinLocalRoom: (roomCode: string) => string;
  onCreateWebRtcInvite: () => Promise<{ peerId: string; inviteCode: string }>;
  onAcceptWebRtcInvite: (inviteCode: string) => Promise<{ peerId: string; replyCode: string }>;
  /** Host: links whichever invite this reply answers. */
  onCompleteWebRtcReply: (replyCode: string) => Promise<{ peerId: string; name: string }>;
  onCreateRejoinInvite?: (seatId: string) => Promise<{ peerId: string; inviteCode: string; label: string }>;
  onDismissInvite?: (peerId: string) => void;
  /** A code that came in through a #join= / #reply= link; pre-fills the matching box. */
  incomingCode?: { kind: 'invite' | 'reply'; code: string } | null;
  onIncomingCodeHandled?: () => void;
  /** The optional TURN relay saved in this browser (the password is never passed back). */
  turn?: { url: string; username: string; hasCredential: boolean } | null;
  /** Returns an error text, or null when saved. */
  onSaveTurn?: (url: string, username: string, credential: string) => string | null;
  onClearTurn?: () => void;
  onDisconnect: () => void;
  onPushEncounter: () => void;
  onRequestResync?: () => void;
  onResyncEveryone?: () => void;
  /** Host: removes a player from the table. */
  onKickPlayer?: (seatId: string) => void;
  /** Host: how an AI seat may act. */
  onSetAiMode?: (seatId: string, mode: AiMode) => void;
  onShareCharacterToPeers: () => void;
  onImportCharacter: (char: RawCharacterState) => Promise<void>;
  onSendRollRequest?: (label: string, kind: 'check' | 'save', abilityOrSkill: string, dc?: number) => void;
  pcTokens?: Array<{ id: string; name: string }>;
  claimedTokenId?: string | null;
  onClaimToken?: (combatantId: string) => void;
  hostAuthoritativeStash?: boolean;
  onSetHostAuthoritativeStash?: (enabled: boolean) => void;
  onLog: (msg: string, tone?: 'info' | 'warn') => void;
}

function inviteStatusText(inv: LiveInviteInfo): string {
  if (inv.status === 'connected') return 'Connected';
  if (inv.status === 'expired') return 'Expired: remove it and invite again';
  if (inv.status === 'failed') return 'Could not connect';
  return `Waiting for the reply (expires ${new Date(inv.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
}

export function LiveTableModal({
  isOpen,
  onClose,
  activeCharacter,
  liveStatus,
  onHostLocalRoom,
  onJoinLocalRoom,
  onCreateWebRtcInvite,
  onAcceptWebRtcInvite,
  onCompleteWebRtcReply,
  onCreateRejoinInvite,
  onDismissInvite,
  incomingCode,
  onIncomingCodeHandled,
  turn,
  onSaveTurn,
  onClearTurn,
  onDisconnect,
  onPushEncounter,
  onRequestResync,
  onResyncEveryone,
  onKickPlayer,
  onSetAiMode,
  onShareCharacterToPeers,
  onImportCharacter,
  onSendRollRequest,
  pcTokens = [],
  claimedTokenId,
  onClaimToken,
  hostAuthoritativeStash = false,
  onSetHostAuthoritativeStash,
  onLog,
}: LiveTableModalProps) {
  const [tab, setTabState] = useState<LiveTab>(readStoredLiveTab);
  const setTab = (next: LiveTab) => {
    setTabState(next);
    try {
      localStorage.setItem(LIVE_TAB_STORAGE_KEY, next);
    } catch {
      // best effort
    }
  };
  const [roomInput, setRoomInput] = useState(() => generateRoomCode());
  const [incomingInvite, setIncomingInvite] = useState('');
  const [generatedReply, setGeneratedReply] = useState('');
  const [incomingReply, setIncomingReply] = useState('');
  const [joinNote, setJoinNote] = useState('');
  const [hostNote, setHostNote] = useState('');
  const [confirmKickId, setConfirmKickId] = useState('');
  const [replacingInvitePeerId, setReplacingInvitePeerId] = useState<string | null>(null);
  const [lastLive, setLastLive] = useState<LastLive | null>(readLastLive);
  const rememberLast = (role: 'host' | 'player') => {
    const next: LastLive = { role, name: activeCharacter.name };
    setLastLive(next);
    try {
      localStorage.setItem(LIVE_LAST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // best effort
    }
  };
  const [turnUrl, setTurnUrl] = useState(turn?.url ?? '');
  const [turnUser, setTurnUser] = useState(turn?.username ?? '');
  useEffect(() => {
    setTurnUrl(turn?.url ?? '');
    setTurnUser(turn?.username ?? '');
  }, [turn?.url, turn?.username]);
  const [turnSecret, setTurnSecret] = useState('');
  const [turnNote, setTurnNote] = useState('');
  const [relayUrl, setRelayUrl] = useState(readRelayUrl);
  const [relayRoom, setRelayRoom] = useState(() => generateRoomCode());
  const [relayNote, setRelayNote] = useState('');
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [copiedNotice, setCopiedNotice] = useState('');
  const [reqKind, setReqKind] = useState<'check' | 'save'>('save');
  const [reqAbilityOrSkill, setReqAbilityOrSkill] = useState('dex');
  const [reqDc, setReqDc] = useState('14');

  const shareCode = encodeCharacterShareCode(activeCharacter);

  const linkBase = `${window.location.origin}${window.location.pathname}`;

  /** Host: a pasted reply links its player by itself (the reply says which invite it answers). */
  const linkReply = async (text: string) => {
    const found = extractLiveCode(text);
    if (found.kind !== 'reply') {
      setHostNote(
        found.kind === 'invite'
          ? 'That is an invite, not a reply. Invites go to players; paste the reply the player sends back.'
          : 'No reply code found in that text. A reply starts with DFA.'
      );
      return;
    }
    try {
      const res = await onCompleteWebRtcReply(found.code);
      setIncomingReply('');
      setHostNote(`Linked ${res.name}. They appear under Players in a moment.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setHostNote(msg);
      onLog(`Link failed: ${msg}`, 'warn');
    }
  };

  const inviteDetected = extractLiveCode(incomingInvite);

  // a #join= / #reply= link opened this page: fill the matching box
  useEffect(() => {
    if (!incomingCode) return;
    let cancelled = false;
    setTab('webrtc');
    if (incomingCode.kind === 'invite') {
      setIncomingInvite(incomingCode.code);
      setJoinNote('Invite link received. Click Join to create your reply.');
    } else {
      setIncomingReply(incomingCode.code);
      const found = extractLiveCode(incomingCode.code);
      if (found.kind === 'reply') {
        void onCompleteWebRtcReply(found.code)
          .then((res) => {
            if (cancelled) return;
            setIncomingReply('');
            setHostNote(`Linked ${res.name}. They appear under Players in a moment.`);
          })
          .catch((err) => {
            if (cancelled) return;
            const msg = err instanceof Error ? err.message : String(err);
            setHostNote(msg);
            onLog(`Link failed: ${msg}`, 'warn');
          });
      } else {
        void linkReply(incomingCode.code);
      }
    }
    onIncomingCodeHandled?.();
    return () => {
      cancelled = true;
    };
    // only when a new code arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingCode]);

  // the "Copied" notice clears itself after 2.5 s; the timer must not outlive the dialog
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedNotice(`Copied ${label}!`);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedNotice(''), 2500);
    } catch {
      onLog('Clipboard write denied by browser.', 'warn');
    }
  };

  const downloadActiveCharacter = () => {
    const blob = new Blob([JSON.stringify(activeCharacter, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeCharacter.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onLog(`Exported single character "${activeCharacter.name}" (.json).`);
  };

  const handleImportCode = async () => {
    if (!shareCodeInput.trim()) return;
    try {
      const parsed = decodeCharacterShareCode(shareCodeInput);
      await onImportCharacter(parsed);
      setShareCodeInput('');
      onClose();
    } catch (err) {
      onLog(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
    }
  };

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="Live Table Sync & Character Sharing">
      <div className="forge-stack">
        <div className="forge-row-between card">
          <div>
            <strong>
              Status:{' '}
              {liveStatus.role === 'idle'
                ? 'Offline (Solo Local)'
                : `${liveStatus.role.toUpperCase()} • ${liveStatus.roomCode || 'WebRTC P2P'}`}
            </strong>
            <div className="forge-muted tabular">
              Connected peers: {liveStatus.peers.filter((p) => p.status !== 'lost').length}
            </div>
            {liveStatus.peers.length > 0 && (
              <ul className="forge-stack" aria-label="Players">
                {liveStatus.peers.map((p) => (
                  <li key={p.id} className="forge-row wrap tabular">
                    <strong>
                      {p.client === 'cli' && (
                        <span role="img" aria-label="AI player" title="AI player (table CLI)">
                          🤖{' '}
                        </span>
                      )}
                      {p.name}
                    </strong>
                    <span className="forge-muted">{peerStatusText(p, liveStatus.role)}</span>
                    {liveStatus.role === 'host' && p.client === 'cli' && p.seatId && onSetAiMode && (
                      <select
                        aria-label={`AI mode for ${p.name}`}
                        className="forge-input ai-mode-select"
                        value={p.aiMode ?? 'approve'}
                        onChange={(e) => onSetAiMode(p.seatId ?? '', e.target.value as AiMode)}
                      >
                        <option value="auto">Auto</option>
                        <option value="approve">Approve</option>
                        <option value="paused">Paused</option>
                      </select>
                    )}
                    {liveStatus.role === 'host' && p.claimedTokenId && (
                      <span className="forge-muted">
                        token: {pcTokens.find((t) => t.id === p.claimedTokenId)?.name ?? p.claimedTokenId}
                      </span>
                    )}
                    {liveStatus.role === 'host' && p.status === 'lost' && p.seatId && onCreateRejoinInvite && (
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          try {
                            await onCreateRejoinInvite(p.seatId ?? '');
                            setTab('webrtc');
                          } catch (err) {
                            onLog(`Rejoin invite failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
                          }
                        }}
                      >
                        Rejoin invite
                      </button>
                    )}
                    {liveStatus.role === 'host' && p.seatId && onKickPlayer && (
                      confirmKickId === p.seatId ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => {
                              onKickPlayer(p.seatId ?? '');
                              setConfirmKickId('');
                            }}
                          >
                            Confirm remove {p.name}
                          </button>
                          <button type="button" className="btn" onClick={() => setConfirmKickId('')}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn" onClick={() => setConfirmKickId(p.seatId ?? '')}>
                          Remove from table
                        </button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {liveStatus.role !== 'idle' && (
            <div className="forge-row wrap">
              {liveStatus.role === 'host' && (
                <button type="button" className="btn btn-primary" onClick={onPushEncounter}>
                  Push Encounter
                </button>
              )}
              {liveStatus.role === 'host' && onResyncEveryone && (
                <button type="button" className="btn" onClick={onResyncEveryone}>
                  Resync everyone
                </button>
              )}
              {liveStatus.role === 'player' && onRequestResync && (
                <button type="button" className="btn" onClick={onRequestResync}>
                  Resync
                </button>
              )}
              <button type="button" className="btn" onClick={onShareCharacterToPeers}>
                Send My Sheet
              </button>
              <button type="button" className="btn btn-danger" onClick={onDisconnect}>
                Disconnect
              </button>
            </div>
          )}
          {liveStatus.role === 'host' && onSetHostAuthoritativeStash && (
            <label className="forge-row text-md">
              <input
                type="checkbox"
                checked={hostAuthoritativeStash}
                onChange={(e) => onSetHostAuthoritativeStash(e.target.checked)}
              />
              <span>Host-authoritative party stash (players send requests)</span>
            </label>
          )}
        </div>

        {liveStatus.role === 'player' && onClaimToken && pcTokens.length > 0 && (
          <div className="card forge-row-between wrap gap-3">
            <div>
              <div className="forge-section-label">CLAIM MY BATTLEMAP TOKEN</div>
              <div className="forge-muted text-sm">
                Select which PC token on the Battlemap you control.
              </div>
            </div>
            <select
              aria-label="Claim battlemap token"
              className="forge-input"
              value={claimedTokenId ?? activeCharacter.id}
              onChange={(e) => onClaimToken(e.target.value)}
            >
              {pcTokens.map((pc) => (
                <option key={pc.id} value={pc.id}>
                  {pc.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {liveStatus.role === 'host' && onSendRollRequest && (
          <div className="card forge-stack">
            <div className="forge-section-label">DM ROLL PROMPT (LIVE TABLE)</div>
            <div className="forge-row wrap">
              <select
                aria-label="Roll request kind"
                className="forge-input"
                value={reqKind}
                onChange={(e) => {
                  const next = e.target.value as 'check' | 'save';
                  setReqKind(next);
                  setReqAbilityOrSkill(next === 'save' ? 'dex' : 'Perception');
                }}
                style={{ width: 115 }}
              >
                <option value="save">Saving Throw</option>
                <option value="check">Skill / Check</option>
              </select>
              <select
                aria-label="Roll request ability or skill"
                className="forge-input"
                value={reqAbilityOrSkill}
                onChange={(e) => setReqAbilityOrSkill(e.target.value)}
                style={{ flex: 1, minWidth: 140 }}
              >
                {reqKind === 'save' ? (
                  <>
                    <option value="str">Strength Save</option>
                    <option value="dex">Dexterity Save</option>
                    <option value="con">Constitution Save</option>
                    <option value="int">Intelligence Save</option>
                    <option value="wis">Wisdom Save</option>
                    <option value="cha">Charisma Save</option>
                  </>
                ) : (
                  <>
                    <option value="Perception">Perception</option>
                    <option value="Stealth">Stealth</option>
                    <option value="Investigation">Investigation</option>
                    <option value="Insight">Insight</option>
                    <option value="Athletics">Athletics</option>
                    <option value="Acrobatics">Acrobatics</option>
                    <option value="Arcana">Arcana</option>
                    <option value="Persuasion">Persuasion</option>
                  </>
                )}
              </select>
              <input
                aria-label="Roll request DC"
                type="number"
                min={1}
                max={35}
                className="forge-input tabular"
                value={reqDc}
                onChange={(e) => setReqDc(e.target.value)}
                style={{ width: 68 }}
                placeholder="DC"
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const dcNum = Number.parseInt(reqDc, 10);
                  const label =
                    reqKind === 'save'
                      ? `${reqAbilityOrSkill.toUpperCase()} Saving Throw`
                      : `${reqAbilityOrSkill} Check`;
                  onSendRollRequest(label, reqKind, reqAbilityOrSkill, Number.isFinite(dcNum) ? dcNum : undefined);
                }}
              >
                Request Roll from Players
              </button>
            </div>
          </div>
        )}

        <div className="pill-row">
          <button
            type="button"
            className={`pill ${tab === 'local' ? 'active' : ''}`}
            onClick={() => setTab('local')}
          >
            Same computer (testing)
          </button>
          <button
            type="button"
            className={`pill ${tab === 'webrtc' ? 'active' : ''}`}
            onClick={() => setTab('webrtc')}
          >
            Remote WebRTC (No Server)
          </button>
          <button
            type="button"
            className={`pill ${tab === 'share' ? 'active' : ''}`}
            onClick={() => setTab('share')}
          >
            Share / Export Character
          </button>
          {copiedNotice && <span className="forge-muted" style={{ color: 'var(--accent-green)' }}>{copiedNotice}</span>}
        </div>

        {tab === 'local' && (
          <div className="card forge-stack">
            <div className="forge-muted">
              For testing on one computer only: instant sync between tabs or windows of this browser via <code>BroadcastChannel</code>. It does not reach other devices; use the Remote WebRTC tab for that. Open Sidereroll in another tab and join with the same room code.
            </div>
            <div className="forge-row wrap">
              <label className="forge-row flex-1">
                <span className="forge-label">ROOM CODE</span>
                <input
                  aria-label="Live room code"
                  type="text"
                  className="forge-input tabular"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                  placeholder="SIDE-A7K2"
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const code = onHostLocalRoom(roomInput);
                  rememberLast('host');
                  setRoomInput(code);
                }}
              >
                Host Room (DM)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const code = onJoinLocalRoom(roomInput);
                  rememberLast('player');
                  setRoomInput(code);
                }}
              >
                Join Room (Player)
              </button>
            </div>
          </div>
        )}

        {tab === 'webrtc' && (
          <div className="card forge-stack">
            <div className="forge-muted">
              Direct link between devices, no account and no server: you swap two short codes (or links) by chat. Codes only describe how to reach your browser; the DM can invite several players, one invite each.
            </div>
            {liveStatus.role === 'idle' && lastLive && (
              <div className="forge-muted">
                Last time: {lastLive.role === 'host' ? 'you hosted' : 'you joined'} as {lastLive.name}.
              </div>
            )}
            {liveStatus.failed && (
              <div className="card" role="alert">
                {describeLiveFailure(Boolean(turn))}
              </div>
            )}
            <div className="forge-grid-2">
              <div className="forge-stack">
                <div className="forge-section-label">HOST A TABLE (DM)</div>
                <ol className="forge-muted" aria-label="Host steps">
                  <li>Click &quot;Invite a player&quot; once for each player.</li>
                  <li>Send each player their invite link (or code) by chat.</li>
                  <li>Paste the reply they send back into the reply box. It links by itself.</li>
                  <li>Done: they appear under Players with a status.</li>
                </ol>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    try {
                      await onCreateWebRtcInvite();
                      rememberLast('host');
                      setHostNote('');
                    } catch (err) {
                      onLog(`WebRTC error: ${err instanceof Error ? err.message : String(err)}`, 'warn');
                    }
                  }}
                >
                  Invite a player
                </button>
                {onDismissInvite && (liveStatus.invites ?? []).filter((i) => i.status === 'expired' || i.status === 'failed').length >= 2 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      for (const dead of liveStatus.invites ?? []) {
                        if (dead.status === 'expired' || dead.status === 'failed') onDismissInvite(dead.peerId);
                      }
                    }}
                  >
                    Clear dead invites
                  </button>
                )}
                {(liveStatus.invites ?? []).map((inv) => {
                  const isDead = inv.status === 'expired' || inv.status === 'failed';
                  return (
                    <div key={inv.peerId} className="card forge-stack" aria-label={`Invite ${inv.label}`}>
                      <div className="forge-row-between wrap">
                        <strong>{inv.label}</strong>
                        <span className="forge-muted">{inviteStatusText(inv)}</span>
                      </div>
                      {inv.status !== 'connected' && !isDead && (
                        <>
                          <textarea readOnly rows={2} className="forge-input" aria-label={`Invite code for ${inv.label}`} value={inv.code} />
                          <div className="forge-row wrap">
                            <button type="button" className="btn" onClick={() => void copyText('Invite Link', buildLiveLink(linkBase, 'join', inv.code))}>
                              Copy invite link
                            </button>
                            <button type="button" className="btn" onClick={() => void copyText('Invite Code', inv.code)}>
                              Copy invite code
                            </button>
                            {onDismissInvite && (
                              <button type="button" className="btn" onClick={() => onDismissInvite(inv.peerId)}>
                                Remove
                              </button>
                            )}
                          </div>
                        </>
                      )}
                      {isDead && (
                        <div className="forge-row wrap">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={replacingInvitePeerId === inv.peerId}
                            onClick={async () => {
                              setReplacingInvitePeerId(inv.peerId);
                              try {
                                await onCreateWebRtcInvite();
                                onDismissInvite?.(inv.peerId);
                                rememberLast('host');
                                setHostNote('');
                              } catch (err) {
                                onLog(`WebRTC error: ${err instanceof Error ? err.message : String(err)}`, 'warn');
                              } finally {
                                setReplacingInvitePeerId((cur) => (cur === inv.peerId ? null : cur));
                              }
                            }}
                          >
                            {replacingInvitePeerId === inv.peerId ? 'Creating...' : 'New invite'}
                          </button>
                          {onDismissInvite && (
                            <button type="button" className="btn" onClick={() => onDismissInvite(inv.peerId)}>
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <textarea
                  rows={2}
                  className="forge-input"
                  aria-label="Paste a player's reply"
                  value={incomingReply}
                  onChange={(e) => {
                    setIncomingReply(e.target.value);
                    setHostNote('');
                    if (extractLiveCode(e.target.value).kind === 'reply') void linkReply(e.target.value);
                  }}
                  placeholder="Paste a player's reply link or code (DFA...)"
                />
                <button type="button" className="btn" disabled={!incomingReply.trim()} onClick={() => void linkReply(incomingReply)}>
                  Link player
                </button>
                {hostNote && <div className="forge-muted" role="status">{hostNote}</div>}
              </div>

              <div className={`forge-stack ${lastLive?.role === 'player' ? 'live-order-first' : ''}`}>
                <div className="forge-section-label">JOIN A TABLE (PLAYER)</div>
                <ol className="forge-muted" aria-label="Player steps">
                  <li>Paste the DM&apos;s invite link or code below (an invite link opens this box pre-filled).</li>
                  <li>Click &quot;Join&quot;.</li>
                  <li>Copy your reply and send it back to the DM.</li>
                  <li>Done once the DM links you: the status shows PLAYER.</li>
                </ol>
                <textarea
                  rows={3}
                  className="forge-input"
                  aria-label="Paste the DM's invite"
                  value={incomingInvite}
                  onChange={(e) => {
                    setIncomingInvite(e.target.value);
                    const kind = extractLiveCode(e.target.value).kind;
                    setJoinNote(kind === 'invite' ? 'Invite found.' : kind === 'reply' ? 'That is a reply code. Replies go back to the DM; paste the DM\'s invite here.' : '');
                  }}
                  placeholder="Paste the DM's invite link or code (DFO...)"
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={inviteDetected.kind !== 'invite'}
                  onClick={async () => {
                    try {
                      const res = await onAcceptWebRtcInvite(inviteDetected.code);
                      rememberLast('player');
                      setGeneratedReply(res.replyCode);
                      setJoinNote('Now copy your reply and send it to the DM.');
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : String(err);
                      setJoinNote(msg);
                      onLog(`Accept failed: ${msg}`, 'warn');
                    }
                  }}
                >
                  Join
                </button>
                {joinNote && <div className="forge-muted" role="status">{joinNote}</div>}
                {generatedReply && (
                  <>
                    <textarea readOnly rows={3} className="forge-input" aria-label="Your reply code" value={generatedReply} />
                    <div className="forge-row wrap">
                      <button type="button" className="btn btn-primary" onClick={() => void copyText('Reply Link', buildLiveLink(linkBase, 'reply', generatedReply))}>
                        Copy reply link
                      </button>
                      <button type="button" className="btn" onClick={() => void copyText('Reply Code', generatedReply)}>
                        Copy reply code
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'webrtc' && (
          <details className="card forge-stack">
            <summary>Optional Room-Code Signaling Relay</summary>
            <div className="forge-stack">
              <div className="forge-muted text-sm">
                Keep zero-server copy-paste by default, or enter a self-hosted HTTP signaling relay URL to exchange WebRTC offers/replies with a short room code.
              </div>
              <div className="forge-row wrap gap-2">
                <input
                  type="url"
                  aria-label="Signaling relay URL"
                  className="forge-input flex-1"
                  value={relayUrl}
                  onChange={(e) => setRelayUrl(e.target.value)}
                  placeholder="https://signal.example.com"
                />
                <input
                  type="text"
                  aria-label="Relay room code"
                  className="forge-input tabular"
                  value={relayRoom}
                  onChange={(e) => setRelayRoom(sanitizeRoomCode(e.target.value))}
                  placeholder="SIDE-A7K2"
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const err = saveRelayUrl(relayUrl);
                    setRelayNote(err ?? (relayUrl.trim() ? 'Relay URL saved.' : 'Relay URL cleared.'));
                  }}
                >
                  Save Relay
                </button>
              </div>
              {relayRoom && generateQrMatrix(relayRoom) && (
                <div className="forge-row wrap gap-3 qr-pairing-row" data-testid="relay-qr-pairing">
                  <QrCodeSvg value={relayRoom} label={`QR code for room ${relayRoom}`} size={96} />
                  <div className="forge-stack gap-1">
                    <div className="forge-muted text-sm">
                      Scan to copy room code <strong className="tabular">{relayRoom}</strong> on another device.
                    </div>
                    <div className="forge-row">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void copyText('Room Code', relayRoom)}
                      >
                        Copy code
                      </button>
                    </div>
                  </div>
                </div>
              )}
              <div className="forge-row wrap gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!relayUrl.trim()}
                  onClick={async () => {
                    try {
                      const inv = await onCreateWebRtcInvite();
                      rememberLast('host');
                      await publishSignalToRelay(relayUrl, relayRoom, 'invite', inv.inviteCode);
                      setRelayNote(`Published invite to room ${relayRoom}. Share the room code with your player.`);
                    } catch (err) {
                      setRelayNote(`Relay error: ${err instanceof Error ? err.message : String(err)}`);
                    }
                  }}
                >
                  Host via Room Code
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!relayUrl.trim()}
                  onClick={async () => {
                    try {
                      const invite = await fetchSignalFromRelay(relayUrl, relayRoom, 'invite');
                      const res = await onAcceptWebRtcInvite(invite);
                      rememberLast('player');
                      await publishSignalToRelay(relayUrl, relayRoom, 'reply', res.replyCode);
                      setRelayNote(`Joined room ${relayRoom} and posted reply. Host can now click Complete.`);
                    } catch (err) {
                      setRelayNote(`Relay error: ${err instanceof Error ? err.message : String(err)}`);
                    }
                  }}
                >
                  Join via Room Code
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!relayUrl.trim()}
                  onClick={async () => {
                    try {
                      const reply = await fetchSignalFromRelay(relayUrl, relayRoom, 'reply');
                      await linkReply(reply);
                      setRelayNote(`Fetched reply from room ${relayRoom} and linked player.`);
                    } catch (err) {
                      setRelayNote(`Relay error: ${err instanceof Error ? err.message : String(err)}`);
                    }
                  }}
                >
                  Host: Complete from Room
                </button>
              </div>
              {relayNote && <div className="forge-muted text-sm" role="status">{relayNote}</div>}
            </div>
          </details>
        )}

        {tab === 'webrtc' && onSaveTurn && (
          <details className="card forge-stack">
            <summary>Connection settings (optional TURN relay)</summary>
            <div className="forge-stack">
              <div className="forge-muted">
                Only needed when two networks cannot reach each other directly. A TURN server relays the traffic. It is stored in this browser only: it is never put in backups, logs or messages to other players. Players need their own TURN setting only if they are the ones behind a strict network.
              </div>
              <label className="forge-field">
                <span className="forge-label">TURN SERVER ADDRESS</span>
                <input
                  type="text"
                  className="forge-input"
                  aria-label="TURN server address"
                  value={turnUrl}
                  onChange={(e) => setTurnUrl(e.target.value)}
                  placeholder="turn:relay.example.com:3478"
                />
              </label>
              <label className="forge-field">
                <span className="forge-label">USER NAME</span>
                <input type="text" className="forge-input" aria-label="TURN user name" value={turnUser} onChange={(e) => setTurnUser(e.target.value)} autoComplete="off" />
              </label>
              <label className="forge-field">
                <span className="forge-label">PASSWORD</span>
                <input
                  type="password"
                  className="forge-input"
                  aria-label="TURN password"
                  value={turnSecret}
                  onChange={(e) => setTurnSecret(e.target.value)}
                  placeholder={turn?.hasCredential ? '(saved, leave empty to keep it)' : ''}
                  autoComplete="off"
                />
              </label>
              <div className="forge-row wrap">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const err = onSaveTurn(turnUrl, turnUser, turnSecret);
                    setTurnNote(err ?? 'Saved. New invites will use it.');
                    if (!err) setTurnSecret('');
                  }}
                >
                  Save TURN server
                </button>
                {turn && onClearTurn && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onClearTurn();
                      setTurnUrl('');
                      setTurnUser('');
                      setTurnSecret('');
                      setTurnNote('Removed.');
                    }}
                  >
                    Remove TURN server
                  </button>
                )}
              </div>
              {turnNote && <div className="forge-muted" role="status">{turnNote}</div>}
            </div>
          </details>
        )}

        {tab === 'share' && (
          <div className="card forge-stack">
            <div className="forge-row wrap">
              <button type="button" className="btn btn-primary" onClick={downloadActiveCharacter}>
                Download {activeCharacter.name} (.json)
              </button>
              <button type="button" className="btn" onClick={() => void copyText('Share Code', shareCode)}>
                Copy Share Code (DFC1)
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const baseUrl = `${window.location.origin}${window.location.pathname}`;
                  void copyText('Shareable Link', `${baseUrl}#char=${shareCode}`);
                }}
              >
                Copy Direct Share URL
              </button>
            </div>

            <label className="forge-field">
              <span className="forge-label">IMPORT SINGLE CHARACTER JSON FILE</span>
              <input
                aria-label="Import single character JSON file"
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const text = await file.text();
                    const parsed = JSON.parse(text) as RawCharacterState;
                    if (!parsed?.name || !Array.isArray(parsed.classes)) {
                      throw new Error('Not a valid single character export.');
                    }
                    await onImportCharacter(parsed);
                    onClose();
                  } catch (err) {
                    onLog(`Character JSON import failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
                  } finally {
                    e.target.value = '';
                  }
                }}
              />
            </label>

            <div className="forge-stack">
              <textarea
                rows={3}
                className="forge-input"
                value={shareCodeInput}
                onChange={(e) => setShareCodeInput(e.target.value)}
                placeholder="Paste a DFC1:... share code or full #char=... link here"
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={!shareCodeInput.trim()}
                onClick={() => void handleImportCode()}
              >
                Import Character Share Code
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
