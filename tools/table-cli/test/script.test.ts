import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLiveTableMessage } from '../../../src/engine/live-protocol';
import { main, seatConfigsFromFile } from '../src/cli';
import { runScriptOnSeat, waitForSeatToken } from '../src/script';
import { createFakeLlm } from '../src/fake-llm';
import { BRENNA_ID, brennaSheet, playerEncounter } from './fixtures';
import { makeTable, seatAi, until } from './harness';

const closers: Array<() => void> = [];
afterEach(() => {
  for (const c of closers.splice(0)) c();
});

describe('table-cli script runner', () => {
  test('executes a MacroBar / Replay-to-Script DSL sequence against a Live Table seat', async () => {
    const t = makeTable();
    closers.push(() => t.host.session.disconnect());
    const s = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => s.seat.close());
    await until(() => t.host.session.getSeat(s.seatId)?.claimedTokenId === BRENNA_ID, 'claim');
    expect(await waitForSeatToken(s.seat, 2000)).toBe(true);

    const script = [
      'move self 4 5',
      'dodge self',
      'hold_breath self',
      'roll 1d20+5 "Perception"',
      'log "Scripted turn complete"',
      'end_turn',
    ].join('\n');

    const res = await runScriptOnSeat(s.seat, script);
    expect(res.ok).toBe(true);
    expect(res.executed).toBe(6);

    await until(() => t.of('token_move').length === 1, 'token_move');
    await until(() => t.of('combat_action').length === 1, 'combat_action');
    await until(() => t.of('token_breath').length === 1, 'token_breath');
    await until(() => t.of('roll').length === 1, 'roll');
    await until(() => t.of('turn_done').length === 1, 'turn_done');
    expect(t.of('token_move')[0]).toMatchObject({ combatantId: BRENNA_ID, x: 4, y: 5 });
    expect((t.of('combat_action')[0] as { action?: string }).action).toBe('dodge');
    expect(t.of('token_breath')[0]).toMatchObject({ combatantId: BRENNA_ID, holding: true, rounds: 30 });
  });

  test('resolves character name aliases, enforces player permissions, and reports unsupported commands', async () => {
    const t = makeTable();
    closers.push(() => t.host.session.disconnect());
    const s = await seatAi(t, brennaSheet(), { model: 'fake', llm: createFakeLlm() });
    closers.push(() => s.seat.close());
    await until(() => t.host.session.getSeat(s.seatId)?.claimedTokenId === BRENNA_ID, 'claim');

    // own character name resolves to self and succeeds
    const ownAlias = await runScriptOnSeat(s.seat, 'dodge "Brenna Ashford"');
    expect(ownAlias.ok).toBe(true);

    // other token is blocked by player permissions
    const otherToken = await runScriptOnSeat(s.seat, 'move goblin-1 2 2');
    expect(otherToken.ok).toBe(false);
    expect(otherToken.error).toMatch(/own token/i);

    // DM-only rule change is blocked
    const rule = await runScriptOnSeat(s.seat, 'rule repeatSavePrompts auto');
    expect(rule.ok).toBe(false);
    expect(rule.error).toMatch(/house rules/i);

    // unsupported player-seat mutation fails clearly instead of succeeding silently
    const cond = await runScriptOnSeat(s.seat, 'condition self "Blessed"');
    expect(cond.ok).toBe(false);
    expect(cond.error).toMatch(/not supported/i);

    // invalid syntax fails fast without running steps
    const bad = await runScriptOnSeat(s.seat, 'unknown_cmd self');
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/Unknown command/i);

    // surface guard works once holdingBreath syncs from host and emits token_breath(holding: false)
    const enc = playerEncounter();
    t.setEncounter({
      ...enc,
      combatants: enc.combatants.map((c) => (c.id === BRENNA_ID ? { ...c, holdingBreath: true } : c)),
    });
    t.push();
    await until(() => s.seat.state.me()?.holdingBreath === true, 'holdingBreath synced');
    expect((await runScriptOnSeat(s.seat, 'surface_breath self')).ok).toBe(true);
    await until(() => t.of('token_breath').length === 1, 'surface token_breath');
    expect(t.of('token_breath')[0]).toMatchObject({ combatantId: BRENNA_ID, holding: false });
  });

  test('validates token_breath protocol, table.json script loading, and validate-script CLI command', async () => {
    expect(parseLiveTableMessage({ type: 'token_breath', senderId: 's', senderName: 'Ann', combatantId: 'pc-1', holding: true, rounds: 30 })).toMatchObject({
      type: 'token_breath',
      combatantId: 'pc-1',
      holding: true,
      rounds: 30,
    });
    expect(parseLiveTableMessage({ type: 'token_breath', senderId: 's', senderName: 'Ann', combatantId: 'pc-1', holding: true, rounds: 9999 })).toBeNull();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'table-cli-script-'));
    try {
      const charPath = path.join(dir, 'brenna.json');
      fs.writeFileSync(charPath, JSON.stringify(brennaSheet()));
      const okScript = path.join(dir, 'turn.dsl');
      fs.writeFileSync(okScript, 'dodge self\nhold_breath self\n');
      const dmScript = path.join(dir, 'dm.dsl');
      fs.writeFileSync(dmScript, 'rule repeatSavePrompts auto\n');
      const tableFile = path.join(dir, 'table.json');
      fs.writeFileSync(
        tableFile,
        JSON.stringify({
          seats: [{ name: 'Brenna', join: 'DFO2:one', character: 'brenna.json', script: 'turn.dsl' }],
        })
      );
      const cfg = seatConfigsFromFile(tableFile);
      expect(cfg.seats[0]?.script).toContain('hold_breath self');

      fs.writeFileSync(
        tableFile,
        JSON.stringify({
          seats: [{ name: 'Brenna', join: 'DFO2:one', character: 'brenna.json', model: 'sol-fast', script: 'turn.dsl' }],
        })
      );
      expect(() => seatConfigsFromFile(tableFile)).toThrow(/only one/i);

      expect(await main(['validate-script', okScript])).toBe(0);
      expect(await main(['validate-script', dmScript, '--role', 'player'])).toBe(1);
      expect(await main(['validate-script', dmScript, '--role', 'dm'])).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
