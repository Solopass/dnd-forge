// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ReplayModal, type ReplayApi } from '../ReplayModal';
import { installDialogPolyfill } from './dialogPolyfill';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import type { GameLogEvent } from '../../engine/game-log';
import { frameFor, type ReplayFrame, type SessionRecord } from '../../engine/replay';

beforeAll(() => installDialogPolyfill());
afterEach(cleanup);

const econ = { action: false, bonus_action: false, reaction: false, free: false, special: false };
const node = (over: Partial<CombatantNode> & { id: string; name: string }): CombatantNode =>
  ({ kind: 'monster', initiative: 10, dexModifier: 0, ac: 13, hp: { current: 7, max: 7, temp: 0 }, conditions: [], turnEconomyUsed: econ, x: 1, y: 1, ...over }) as CombatantNode;

const T0 = 1_700_000_000_000;
const first: CombatEncounterState = {
  id: 'e1',
  name: 'Ambush',
  round: 1,
  activeTurnIndex: 0,
  combatants: [
    node({ id: 'pc1', name: 'Ann', kind: 'pc', x: 2, y: 2 }),
    node({ id: 'g1', name: 'Gobbo', x: 5, y: 5 }),
    node({ id: 'g2', name: 'Lurker', hidden: true, x: 7, y: 7 }),
  ],
  activeEffects: [],
  log: [],
  map: { cols: 12, rows: 12, gridFeet: 5, templates: [] },
};
const second: CombatEncounterState = { ...first, combatants: first.combatants.map((c) => (c.id === 'g1' ? { ...c, x: 6, y: 6 } : c)) };

const session: SessionRecord = { id: 's1', campaignId: 'camp', number: 1, title: 'Opening night', startedAt: T0, endedAt: T0 + 5000, recordedAs: 'dm' };

function makeFrames(): ReplayFrame[] {
  const a = frameFor(null, first, 0)!;
  const b = frameFor(first, second, 0)!;
  return [
    { sessionId: 's1', campaignId: 'camp', timestamp: T0, kind: a.kind, data: a.data },
    { sessionId: 's1', campaignId: 'camp', timestamp: T0 + 2000, kind: b.kind, data: b.data },
  ];
}

const ev = (timestamp: number, over: Partial<GameLogEvent>): GameLogEvent => ({
  campaignId: 'camp', timestamp, kind: 'roll', senderId: 's', senderName: 'Ann', visibility: 'public', tone: 'roll', text: 'x', ...over,
});

function api(over: Partial<ReplayApi> = {}): ReplayApi {
  return {
    campaign: { sessions: [session] } as never,
    activeSession: null,
    loadList: vi.fn(async () => ({ frameCounts: { s1: 2 }, logTimes: [T0 + 500, T0 + 600] })),
    loadData: vi.fn(async () => ({
      frames: makeFrames(),
      assets: {},
      events: [
        ev(T0 + 500, { text: 'Stealth: 12', card: { label: 'Stealth', mode: 'normal', total: 12 } }),
        ev(T0 + 600, { text: 'Lurker bites Ann', visibility: 'dm_hidden' }),
      ],
    })),
    onStart: vi.fn(),
    onEnd: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(async () => undefined),
    autoRecord: true,
    onSetAutoRecord: vi.fn(),
    ...over,
  };
}

const mapText = () => document.querySelector('.replay__map')?.textContent ?? '';

describe('ReplayModal', () => {
  it('lists the sessions and renames and deletes only after the in-page confirm', async () => {
    const a = api();
    render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    expect(await screen.findByText(/Session 1: Opening night/)).toBeTruthy();
    expect(screen.getByText(/2 frames/)).toBeTruthy();
    expect(screen.getByText(/recorded on this computer/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.change(screen.getByLabelText('Session title'), { target: { value: 'The Vault' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(a.onRename).toHaveBeenCalledWith('s1', 'The Vault');

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(a.onDelete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: /Confirm delete replay/ });
    expect(within(confirm).getByText(/The game log lines stay/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Yes, delete the replay' }));
    expect(a.onDelete).toHaveBeenCalledWith('s1');
  });

  it('offers Start while idle and End while recording', async () => {
    const a = api();
    const { rerender } = render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start session' }));
    expect(a.onStart).toHaveBeenCalled();
    rerender(<ReplayModal isOpen onClose={() => {}} api={{ ...a, activeSession: { ...session, endedAt: undefined } }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'End session' }));
    expect(a.onEnd).toHaveBeenCalled();
  });

  it('scrubs: tokens move with time and the log fills in; Player view never shows the hidden goblin or its rolls', async () => {
    const a = api();
    render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Watch' }));
    const scrub = (await screen.findByLabelText('Replay position')) as HTMLInputElement;
    await waitFor(() => expect(mapText()).toContain('Go'), { timeout: 10_000 });

    // at the start the log is empty; after the rolls it has both lines (DM view)
    expect(screen.getByText(/Nothing rolled or said yet/)).toBeTruthy();
    fireEvent.change(scrub, { target: { value: String(T0 + 3000) } });
    const log = screen.getByRole('log');
    expect(within(log).getByText('Stealth')).toBeTruthy();
    expect(within(log).getByText(/Lurker bites Ann/)).toBeTruthy();
    expect(document.querySelectorAll('.replay__map g').length).toBeGreaterThan(0);
    const dmTokens = document.querySelector('.replay__map')!.innerHTML;
    expect(dmTokens).toContain('Lurker');

    fireEvent.click(screen.getByRole('button', { name: 'Player view' }));
    await waitFor(() => expect(document.querySelector('.replay__map')!.innerHTML).not.toContain('Lurker'));
    expect(within(screen.getByRole('log')).queryByText(/Lurker/)).toBeNull();
    expect(within(screen.getByRole('log')).getByText('Stealth')).toBeTruthy();

    // jump to next roll goes to the first roll from the start
    fireEvent.change(scrub, { target: { value: String(T0) } });
    fireEvent.click(screen.getByRole('button', { name: 'Next roll' }));
    expect(Number(scrub.value)).toBe(T0 + 500);
  });

  it('a player-recorded session has no DM/Player switch', async () => {
    const a = api({ campaign: { sessions: [{ ...session, recordedAs: 'player' }] } as never });
    render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Watch' }));
    await screen.findByLabelText('Replay position');
    expect(screen.queryByRole('button', { name: 'Player view' })).toBeNull();
  });

  it('opens Create script panel, generates DSL from the replay, and saves a script macro', async () => {
    const onAddScriptMacro = vi.fn(() => ({ ok: true as const }));
    const onAddMacro = vi.fn(() => ({ ok: true as const }));
    const a = api({ activeCharacterName: 'Ann', onAddScriptMacro, onAddMacro });
    render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Watch' }));
    await screen.findByLabelText('Replay position');

    fireEvent.click(screen.getByRole('button', { name: 'Create script' }));
    const panel = screen.getByRole('region', { name: 'Create script from replay' });
    fireEvent.change(within(panel).getByLabelText('Script actor'), { target: { value: '' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Whole session' }));

    const textarea = within(panel).getByLabelText('Generated command script') as HTMLTextAreaElement;
    await waitFor(() => expect(textarea.value).toContain('move g1 6 6'));

    fireEvent.change(within(panel).getByLabelText('Replay script macro name'), { target: { value: 'Ann Opening' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save as Script Macro' }));
    expect(onAddScriptMacro).toHaveBeenCalledWith('Ann Opening', textarea.value);
    expect(within(panel).getByText('Saved as script macro.')).toBeTruthy();
  });

  it('clears loading state when loadData rejects instead of staying stuck', async () => {
    const a = api({
      loadData: vi.fn(async () => {
        throw new Error('IndexedDB read failed');
      }),
    });
    render(<ReplayModal isOpen onClose={() => {}} api={a} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Watch' }));
    await waitFor(() => expect(screen.queryByText(/Loading/i)).toBeNull());
  });
});
