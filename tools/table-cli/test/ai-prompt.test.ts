import { describe, expect, test } from 'bun:test';
import { TURN_SCHEMA, buildPrompt, buildTurnView, checkDecision, parseDecision, rejectionFeedback, summarizeDecision } from '../src/ai-prompt';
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
  const passed = (r: ReturnType<typeof checkDecision>) => {
    if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
    return r.decision;
  };
  const rejected = (r: ReturnType<typeof checkDecision>) => {
    if (r.ok) throw new Error('expected a rejection');
    return r;
  };

  test('a valid move and attack pass; the move is clamped to speed', () => {
    const view = viewOf(brennaSheet());
    const r = passed(checkDecision(view, { ...attack('goblin-1'), move: { x: 8, y: 5 } }));
    expect(r.fellBackBecause).toBeUndefined();
    expect(r.move).toBeDefined();
    const moved = Math.max(Math.abs((r.move?.x ?? 2) - 2), Math.abs((r.move?.y ?? 5) - 5));
    expect(moved).toBeLessThanOrEqual(6);
    // 6 cells from x=2 reaches x=8 only if free: goblin-1 stands there, so the token stops next to it (a longsword reaches 5 ft)
    expect(r.move).toEqual({ x: 7, y: 5 });
    expect(r.action.targetId).toBe('goblin-1');
    // a changed move is a warning, not a rejection
    expect(r.warnings.map((w) => w.code)).toEqual(['move_clamped']);
  });

  test('walls block the way: the token cannot stand behind a wall it cannot walk round', () => {
    const enc = playerEncounter();
    enc.map!.terrainCells = Array.from({ length: 12 }, (_, y) => ({ x: 4, y, kind: 'wall' as const }));
    const view = viewOf(brennaSheet(), enc);
    const r = passed(checkDecision(view, { action: { type: 'dodge' }, move: { x: 8, y: 5 } }));
    expect(r.move).toEqual({ x: 3, y: 5 });
  });

  test('every rejection has a code, a message with the real numbers and the valid options', () => {
    const view = viewOf(brennaSheet());
    const unknownAct = rejected(checkDecision(view, attack('goblin-1', 'act-nope')));
    expect(unknownAct.error.code).toBe('unknown_activity');
    expect(unknownAct.error.message).toContain('act-nope');
    expect(unknownAct.error.options.activities.map((a) => a.id)).toContain('act-srd14-wpn-longsword');
    expect(unknownAct.fallback.action.type).toBe('dodge');
    expect(unknownAct.fallback.fellBackBecause).toStartWith('unknown_activity:');

    const noTarget = rejected(checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-wpn-longsword' } }));
    expect(noTarget.error.code).toBe('needs_target');
    expect(noTarget.error.options.targets.map((t) => t.id)).toEqual(['goblin-1', 'goblin-2']);

    const unknownTarget = rejected(checkDecision(view, attack('goblin-3')));
    expect(unknownTarget.error.code).toBe('unknown_target');
    expect(unknownTarget.error.message).toContain('goblin-3');

    expect(rejected(checkDecision(view, attack(BRENNA_ID))).error.code).toBe('self_target');
    const ally = rejected(checkDecision(view, attack(PIP_ID)));
    expect(ally.error.code).toBe('ally_target');
    expect(ally.error.message).toContain('Pip Quillfeather');

    const far = rejected(checkDecision(view, attack('goblin-1')));
    expect(far.error.code).toBe('out_of_range');
    expect(far.error.message).toContain('Goblin 1 is 30 ft away; Longsword reaches 5 ft.');
    expect(far.error.message).toContain('No visible foe is in reach');
    expect(far.error.options.targets[0]).toEqual({ id: 'goblin-1', name: 'Goblin 1', distanceFeet: 30, inReach: false });
    expect(far.error.options.text).toContain('goblin-1 (Goblin 1, 30 ft, out of reach)');
    expect(far.error.hint).toContain('Move closer');
    // the fallback keeps nothing but Dodge, with the reason
    expect(far.fallback.fallbackError?.code).toBe('out_of_range');
  });

  test('out_of_range names the targets that are in reach', () => {
    const enc = playerEncounter();
    enc.combatants = enc.combatants.map((c) => (c.id === 'goblin-2' ? { ...c, x: 3, y: 5 } : c));
    const r = rejected(checkDecision(viewOf(brennaSheet(), enc), attack('goblin-1')));
    expect(r.error.message).toContain('Targets in reach: Goblin 2 (goblin-2, 5 ft).');
  });

  test('hidden_target, target_down and not_visible', () => {
    const hid = playerEncounter();
    hid.combatants = hid.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, hidden: true } : c));
    const h = rejected(checkDecision(viewOf(brennaSheet(), hid), attack('goblin-1')));
    expect(h.error.code).toBe('hidden_target');
    expect(h.error.message).not.toContain('Goblin 1');

    const down = playerEncounter();
    down.combatants = down.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, healthBand: 'down' as const } : c));
    const d = rejected(checkDecision(viewOf(brennaSheet(), down), attack('goblin-1')));
    expect(d.error.code).toBe('target_down');
    expect(d.error.options.targets.map((t) => t.id)).toEqual(['goblin-2']);

    const dark = playerEncounter();
    dark.map = { ...dark.map!, dynamicVision: true, terrainCells: Array.from({ length: 12 }, (_, y) => ({ x: 5, y, kind: 'wall' as const })) };
    const v = rejected(checkDecision(viewOf(brennaSheet(), dark), attack('goblin-1')));
    expect(v.error.code).toBe('not_visible');
  });

  test('no_slot: a spell whose slots are spent', () => {
    const sheet = pipSheet();
    sheet.resources = sheet.resources.map((r) => ({ ...r, current: 0 }));
    const r = rejected(checkDecision(viewOf(sheet), { action: { type: 'activity', activityId: 'act-srd14-spl-burning-hands', targetId: 'goblin-1' } }));
    expect(r.error.code).toBe('no_slot');
    expect(r.error.options.activities.map((a) => a.id)).toContain('act-srd14-spl-fire-bolt');
  });

  test('a move into a good attack passes', () => {
    const view = viewOf(brennaSheet());
    const ok = passed(checkDecision(view, { ...attack('goblin-1'), move: { x: 7, y: 5 } }));
    expect(ok.action.type).toBe('activity');
    expect(ok.warnings).toEqual([]);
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
    expect(r.ok).toBe(true);
  });

  test('dash doubles the reach of the move', () => {
    const view = viewOf(brennaSheet());
    const far = passed(checkDecision(view, { action: { type: 'dash' }, move: { x: 14, y: 9 } }));
    expect(Math.max(Math.abs((far.move?.x ?? 0) - 2), Math.abs((far.move?.y ?? 0) - 5))).toBeGreaterThan(6);
    const normal = passed(checkDecision(view, { action: { type: 'dodge' }, move: { x: 14, y: 9 } }));
    expect(Math.max(Math.abs((normal.move?.x ?? 0) - 2), Math.abs((normal.move?.y ?? 0) - 5))).toBeLessThanOrEqual(6);
  });

  test('summary reads like a plan; a fallback shows its reason', () => {
    const view = viewOf(brennaSheet());
    const d = passed(checkDecision(view, { ...attack('goblin-1'), move: { x: 7, y: 5 }, say: 'For the guild!' }));
    expect(summarizeDecision(view, d)).toBe('Brenna Ashford: move to 7,5, Longsword on Goblin 1. "For the guild!"');
    const fb = rejected(checkDecision(view, attack('goblin-1'))).fallback;
    expect(summarizeDecision(view, fb)).toStartWith('Brenna Ashford: dodge [fallback: out_of_range: Goblin 1 is 30 ft away');
  });

  test('rejectionFeedback is the message the model gets back', () => {
    const view = viewOf(brennaSheet());
    const e = rejected(checkDecision(view, attack('goblin-1'))).error;
    const text = rejectionFeedback(e);
    expect(text).toStartWith('That action was rejected: Goblin 1 is 30 ft away; Longsword reaches 5 ft.');
    expect(text).toContain('Valid options: Actions:');
    expect(text).toEndWith('Answer again.');
  });

  test('the DM-side encounter keeps the hidden goblin (sanity check of the fixture)', () => {
    expect(dmEncounter().combatants.some((c) => c.id === 'goblin-3')).toBe(true);
    expect(playerEncounter().combatants.some((c) => c.id === 'goblin-3')).toBe(false);
    expect(BRENNA_ID).toBe('char-cli-brenna');
  });
});

describe('combatStarted', () => {
  const stateWith = (patch: Partial<ReturnType<typeof playerEncounter>>) => {
    const st = new TableState(brennaSheet());
    st.setEncounter({ ...playerEncounter(0), ...patch });
    return st;
  };
  test('the host flag decides when it is there', () => {
    expect(stateWith({ initiativeRolled: false, round: 3 }).combatStarted()).toBe(false);
    expect(stateWith({ initiativeRolled: true }).combatStarted()).toBe(true);
    expect(stateWith({ initiativeRolled: false }).myTurnKey()).toBeNull();
    expect(stateWith({ initiativeRolled: true }).myTurnKey()).toContain(BRENNA_ID);
  });
  test('without the flag (an older host) a later round or a "Turn started" line shows the fight began', () => {
    const { initiativeRolled: _drop, ...bare } = playerEncounter(0);
    void _drop;
    const st = (patch: object) => {
      const s = new TableState(brennaSheet());
      s.setEncounter({ ...bare, ...patch } as ReturnType<typeof playerEncounter>);
      return s;
    };
    expect(st({}).combatStarted()).toBe(false);
    expect(st({ round: 2 }).combatStarted()).toBe(true);
    expect(st({ log: [{ id: 'l1', round: 1, timestamp: 0, message: 'Turn started: Brenna Ashford', severity: 'info' }] }).combatStarted()).toBe(true);
  });
});
