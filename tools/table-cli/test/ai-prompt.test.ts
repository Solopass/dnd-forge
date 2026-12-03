import { describe, expect, test } from 'bun:test';
import { TURN_SCHEMA, buildPrompt, buildTurnView, checkDecision, parseDecision, summarizeDecision } from '../src/ai-prompt';
import { TableState } from '../src/table-state';
import { BRENNA_ID, PIP_ID, brennaSheet, dmEncounter, pipSheet, playerEncounter } from './fixtures';

function viewOf(sheet: ReturnType<typeof brennaSheet>, enc = playerEncounter()) {
  const st = new TableState(sheet);
  st.setEncounter(enc);
  const view = buildTurnView(st);
  if (!view) throw new Error('no view');
  return view;
}

describe('prompt', () => {
  test('is compact and matches the snapshot', () => {
    const view = viewOf(brennaSheet());
    view.log.push('Goblin 1: Scimitar attack misses Brenna.', 'Pip Quillfeather: Fire Bolt hits.');
    const [system, user] = buildPrompt(view);
    expect(system?.role).toBe('system');
    expect(user?.content.length).toBeLessThan(2300);
    expect(user?.content).toMatchSnapshot();
  });

  test('never mentions the hidden goblin or any monster hit points', () => {
    const text = buildPrompt(viewOf(brennaSheet())).map((m) => m.content).join('\n');
    expect(text).not.toContain('goblin-3');
    expect(text).not.toContain('Hidden Goblin');
    expect(text).toContain('goblin-1');
    expect(text).toMatch(/healthy/);
  });

  test('a foe that is down is not offered as a target, a fallen friend still is', () => {
    const enc = playerEncounter();
    enc.combatants = enc.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, healthBand: 'down' as const } : c.id === 'char-cli-pip' ? { ...c, hp: { current: 0, max: 20, temp: 0 } } : c));
    const text = buildPrompt(viewOf(brennaSheet(), enc))[1]?.content ?? '';
    expect(text).not.toContain('goblin-1');
    expect(text).toContain('goblin-2');
    expect(text).toMatch(/char-cli-pip .* down/);
  });

  test('the short retry prompt drops the log and the persona', () => {
    const view = viewOf(brennaSheet());
    view.log.push('A long line that is only in the full prompt.');
    const full = buildPrompt(view)[1]?.content ?? '';
    const short = buildPrompt(view, { short: true })[1]?.content ?? '';
    expect(short.length).toBeLessThan(full.length);
    expect(short).not.toContain('only in the full prompt');
  });

  test('a rejection note goes back into the prompt', () => {
    const text = buildPrompt(viewOf(brennaSheet()), { rejection: 'too risky' })[1]?.content ?? '';
    expect(text).toContain('rejected your last plan: too risky');
  });

  test('the schema requires an action and nothing else', () => {
    expect(TURN_SCHEMA.required).toEqual(['action']);
    expect(TURN_SCHEMA.properties.action.properties.type.enum).toContain('dodge');
  });
});

describe('parseDecision', () => {
  test('reads a good reply, also inside a code fence', () => {
    const r = parseDecision('```json\n{"move":{"x":3.2,"y":5},"action":{"type":"activity","activityId":"a","targetId":"goblin-1"},"say":"Hah"}\n```');
    expect(r).toEqual({ ok: true, decision: { move: { x: 3, y: 5 }, action: { type: 'activity', activityId: 'a', targetId: 'goblin-1' }, say: 'Hah' } });
  });
  test('rejects replies that are not usable', () => {
    for (const bad of ['', 'no json here', '{"action":{"type":"fly"}}', '{"move":{"x":1,"y":2}}', '[1,2]', '{"action":{"ty']) {
      expect(parseDecision(bad).ok).toBe(false);
    }
  });
});

describe('checkDecision (the rules have the last word)', () => {
  const attack = (targetId: string, activityId = 'act-srd14-wpn-longsword') => ({ action: { type: 'activity' as const, activityId, targetId } });

  test('a valid move and attack pass; the move is clamped to speed', () => {
    const view = viewOf(brennaSheet());
    const r = checkDecision(view, { ...attack('goblin-1'), move: { x: 8, y: 5 } });
    expect(r.fellBackBecause).toBeUndefined();
    expect(r.move).toBeDefined();
    const moved = Math.max(Math.abs((r.move?.x ?? 2) - 2), Math.abs((r.move?.y ?? 5) - 5));
    expect(moved).toBeLessThanOrEqual(6);
    // 6 cells from x=2 reaches x=8 only if free: goblin-1 stands there, so the token stops next to it (a longsword reaches 5 ft)
    expect(r.move).toEqual({ x: 7, y: 5 });
    expect(r.action.targetId).toBe('goblin-1');
  });

  test('walls block the way: the token cannot stand behind a wall it cannot walk round', () => {
    const enc = playerEncounter();
    enc.map!.terrainCells = Array.from({ length: 12 }, (_, y) => ({ x: 4, y, kind: 'wall' as const }));
    const view = viewOf(brennaSheet(), enc);
    const r = checkDecision(view, { action: { type: 'dodge' }, move: { x: 8, y: 5 } });
    expect(r.move).toEqual({ x: 3, y: 5 });
  });

  test('unknown activity, hidden target, ally, out of reach and missing target all become Dodge', () => {
    const view = viewOf(brennaSheet());
    expect(checkDecision(view, attack('goblin-1', 'act-nope')).action.type).toBe('dodge');
    expect(checkDecision(view, attack('goblin-3')).fellBackBecause).toContain('unknown target');
    expect(checkDecision(view, attack(PIP_ID)).fellBackBecause).toContain('ally');
    expect(checkDecision(view, attack('goblin-1')).fellBackBecause).toContain('away');
    expect(checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword' } }).fellBackBecause).toContain('needs a target');
    const ok = checkDecision(view, { ...attack('goblin-1'), move: { x: 7, y: 5 } });
    expect(ok.action.type).toBe('activity');
  });

  test('a spell the wizard has no slot for is not on offer', () => {
    const sheet = pipSheet();
    sheet.resources = sheet.resources.map((r) => ({ ...r, current: 0 }));
    const view = viewOf(sheet);
    expect(view.activities.map((a) => a.id)).not.toContain('act-srd14-spl-burning-hands');
    expect(view.activities.map((a) => a.id)).toContain('act-srd14-spl-fire-bolt');
  });

  test('range comes from the spell: Fire Bolt reaches 120 ft', () => {
    const view = viewOf(pipSheet());
    const r = checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-spl-fire-bolt', targetId: 'goblin-2' } });
    expect(r.fellBackBecause).toBeUndefined();
  });

  test('dash doubles the reach of the move', () => {
    const view = viewOf(brennaSheet());
    const far = checkDecision(view, { action: { type: 'dash' }, move: { x: 14, y: 9 } });
    expect(Math.max(Math.abs((far.move?.x ?? 0) - 2), Math.abs((far.move?.y ?? 0) - 5))).toBeGreaterThan(6);
    const normal = checkDecision(view, { action: { type: 'dodge' }, move: { x: 14, y: 9 } });
    expect(Math.max(Math.abs((normal.move?.x ?? 0) - 2), Math.abs((normal.move?.y ?? 0) - 5))).toBeLessThanOrEqual(6);
  });

  test('summary reads like a plan', () => {
    const view = viewOf(brennaSheet());
    const d = checkDecision(view, { ...attack('goblin-1'), move: { x: 7, y: 5 }, say: 'For the guild!' });
    expect(summarizeDecision(view, d)).toBe('Brenna Ashford: move to 7,5, Longsword on Goblin 1. "For the guild!"');
  });

  test('the DM-side encounter keeps the hidden goblin (sanity check of the fixture)', () => {
    expect(dmEncounter().combatants.some((c) => c.id === 'goblin-3')).toBe(true);
    expect(playerEncounter().combatants.some((c) => c.id === 'goblin-3')).toBe(false);
    expect(BRENNA_ID).toBe('char-cli-brenna');
  });
});
