import { describe, expect, test } from 'bun:test';
import { MAX_AREA_TARGETS, TURN_SCHEMA, buildPrompt, buildTurnView, checkDecision, parseDecision, rejectionFeedback, summarizeDecision } from '../src/ai-prompt';
import { activityArea, areaText } from '../src/movement';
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

describe('area actions (several targets)', () => {
  /** Pip at 2,7 with goblin-1 at 4,7 (10 ft), goblin-2 at 4,8 (10 ft), plus extra foes placed by the test. */
  function packEncounter(extra: Array<{ id: string; x: number; y: number }> = []) {
    const enc = playerEncounter();
    const goblin = enc.combatants.find((c) => c.id === 'goblin-1')!;
    enc.combatants = enc.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, x: 4, y: 7 } : c.id === 'goblin-2' ? { ...c, x: 4, y: 8 } : c));
    for (const e of extra) enc.combatants.push({ ...goblin, id: e.id, name: e.id.replace('-', ' '), x: e.x, y: e.y });
    return enc;
  }
  const burn = (targetIds: string[], targetId = targetIds[0]) => ({ action: { type: 'activity' as const, activityId: 'act-srd14-spl-burning-hands', ...(targetId ? { targetId } : {}), targetIds } });
  const rejected = (r: ReturnType<typeof checkDecision>) => {
    if (r.ok) throw new Error('expected a rejection');
    return r;
  };

  test('the prompt marks area actions with their size and tells the model to list every target', () => {
    const pip = buildPrompt(viewOf(pipSheet(), packEncounter()))[1]?.content ?? '';
    expect(pip).toMatch(/Burning Hands \| .*AREA 15 ft cone from you/);
    expect(pip).not.toMatch(/Fire Bolt \| .*AREA/);
    expect(pip).toContain('targetIds');
    const brenna = buildPrompt(viewOf(brennaSheet()))[1]?.content ?? '';
    expect(brenna).not.toContain('AREA');
    expect(brenna).not.toContain('targetIds');
  });

  test('the area is read from the text: a cone from you, a sphere that needs its own words, never a plain range', () => {
    const acts = (sheet: ReturnType<typeof pipSheet>) => viewOf(sheet, packEncounter()).activities;
    const by = (id: string) => acts(pipSheet()).find((a) => a.id === id)!;
    expect(activityArea(by('act-srd14-spl-burning-hands'))).toEqual({ kind: 'cone', sizeFeet: 15, origin: 'self' });
    expect(activityArea(by('act-srd14-spl-fire-bolt'))).toBeNull();
    const base = by('act-srd14-spl-fire-bolt');
    const fireball = { ...base, description: 'Each creature in a 20-foot-radius sphere centered on that point makes a save.', spellMeta: { ...base.spellMeta!, range: '150 feet' } };
    expect(activityArea(fireball)).toEqual({ kind: 'sphere', sizeFeet: 20, origin: 'point' });
    const ranged = { ...base, description: 'A creature within 30 feet of you takes damage.', spellMeta: { ...base.spellMeta!, range: '30 feet' } };
    expect(activityArea(ranged)).toBeNull();
    expect(areaText({ kind: 'sphere', sizeFeet: 20, origin: 'point' })).toBe('20 ft sphere');
  });

  test('parseDecision keeps targetId working and reads targetIds (first is the main target, no duplicates, capped)', () => {
    const one = parseDecision('{"action":{"type":"activity","activityId":"a","targetId":"g1"}}');
    expect(one).toEqual({ ok: true, decision: { action: { type: 'activity', activityId: 'a', targetId: 'g1' } } });
    const many = parseDecision('{"action":{"type":"activity","activityId":"a","targetId":"g2","targetIds":["g1","g2","g3",7,""]}}');
    expect(many).toEqual({ ok: true, decision: { action: { type: 'activity', activityId: 'a', targetId: 'g2', targetIds: ['g2', 'g1', 'g3'] } } });
    const onlyList = parseDecision('{"action":{"type":"activity","activityId":"a","targetIds":["g1","g2"]}}');
    expect(onlyList).toEqual({ ok: true, decision: { action: { type: 'activity', activityId: 'a', targetId: 'g1', targetIds: ['g1', 'g2'] } } });
    const flood = parseDecision(`{"action":{"type":"activity","targetIds":[${Array.from({ length: 30 }, (_, i) => `"t${i}"`).join(',')}]}}`);
    expect(flood.ok && flood.decision.action.targetIds?.length).toBe(MAX_AREA_TARGETS);
    expect(TURN_SCHEMA.properties.action.properties.targetIds.maxItems).toBe(MAX_AREA_TARGETS);
  });

  test('every foe inside a cone from the caster passes, and all of them are kept', () => {
    const view = viewOf(pipSheet(), packEncounter());
    const r = checkDecision(view, burn(['goblin-1', 'goblin-2']));
    if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
    expect(r.decision.action.targetId).toBe('goblin-1');
    expect(r.decision.action.targetIds).toEqual(['goblin-1', 'goblin-2']);
    expect(summarizeDecision(view, r.decision)).toBe('Pip Quillfeather: Burning Hands on Goblin 1, Goblin 2');
  });

  test('an area action that names only its main target gets every other foe inside the area added by the rules', () => {
    // seen in a real run: the model wrote only targetId for Burning Hands although the prompt listed the full answer
    const view = viewOf(pipSheet(), packEncounter([{ id: 'wolf-9', x: 9, y: 7 }]));
    const r = checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-spl-burning-hands', targetId: 'goblin-1' } });
    if (!r.ok) throw new Error(`rejected: ${r.error.code} ${r.error.message}`);
    expect(r.decision.action.targetIds).toEqual(['goblin-1', 'goblin-2']); // wolf 9 is outside the cone
    expect(r.decision.notes?.join(' ')).toContain('also catches Goblin 2 (added by the rules)');
  });

  test('outside_area: an extra target beyond the cone, with the real numbers and who is inside', () => {
    const view = viewOf(pipSheet(), packEncounter([{ id: 'wolf-9', x: 9, y: 7 }]));
    const r = rejected(checkDecision(view, burn(['goblin-1', 'wolf-9', 'goblin-2'])));
    expect(r.error.code).toBe('outside_area');
    expect(r.error.message).toBe('wolf 9 is 35 ft from you; Burning Hands covers a 15 ft cone from you.');
    expect(r.error.hint).toContain('Leave wolf 9 out of targetIds');
    expect(r.error.hint).toContain('Goblin 2 (goblin-2, 10 ft)');
    expect(r.fallback.fallbackError?.code).toBe('outside_area');
    expect(rejectionFeedback(r.error)).toContain('35 ft from you');
  });

  test('a main target that is out of reach is still out_of_range', () => {
    const view = viewOf(pipSheet(), packEncounter([{ id: 'wolf-9', x: 9, y: 7 }]));
    expect(rejected(checkDecision(view, burn(['wolf-9', 'goblin-1']))).error.code).toBe('out_of_range');
  });

  test('a sphere around a chosen point is measured from the main target', () => {
    const view = viewOf(pipSheet(), packEncounter([{ id: 'wolf-9', x: 9, y: 7 }, { id: 'wolf-8', x: 6, y: 7 }]));
    const base = view.activities.find((a) => a.id === 'act-srd14-spl-burning-hands')!;
    const fireball = { ...base, description: 'Each creature in a 20-foot-radius sphere centered on that point makes a save.', spellMeta: { ...base.spellMeta!, range: '150 feet' } };
    const v = { ...view, activities: [fireball] };
    const ok = checkDecision(v, burn(['wolf-8', 'goblin-1', 'goblin-2']));
    expect(ok.ok).toBe(true);
    const far = rejected(checkDecision({ ...v, activities: [{ ...fireball, description: fireball.description!.replace('20-foot', '10-foot') }] }, burn(['goblin-1', 'wolf-9'])));
    expect(far.error.code).toBe('outside_area');
    expect(far.error.message).toBe('wolf 9 is 25 ft from Goblin 1; Burning Hands covers a 10 ft sphere around Goblin 1.');
  });

  test('every extra target gets the normal checks (ally, hidden, unknown)', () => {
    const view = viewOf(pipSheet(), packEncounter());
    expect(rejected(checkDecision(view, burn(['goblin-1', 'char-cli-brenna']))).error.code).toBe('ally_target');
    expect(rejected(checkDecision(view, burn(['goblin-1', 'goblin-3']))).error.code).toBe('unknown_target');
    expect(rejected(checkDecision(view, burn(['goblin-1', 'nobody']))).error.code).toBe('unknown_target');
  });

  test('a one-target action keeps only its main target and says so', () => {
    const view = viewOf(pipSheet(), packEncounter());
    const r = checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-spl-fire-bolt', targetId: 'goblin-1', targetIds: ['goblin-1', 'goblin-2'] } });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.decision.action.targetIds).toBeUndefined();
    expect(r.decision.notes.join(' ')).toContain('Fire Bolt hits one target; only Goblin 1 is kept');
  });
});

describe('reach column (melee without moving first)', () => {
  const place = (positions: Record<string, { x: number; y: number }>) => {
    const enc = playerEncounter();
    enc.combatants = enc.combatants.map((c) => (positions[c.id] ? { ...c, ...positions[c.id] } : c));
    return enc;
  };
  const lineOf = (text: string, id: string) => text.split('\n').find((l) => l.startsWith(`- ${id} `)) ?? '';

  test('each foe says whether the sword reaches it now, after a walk, only with Dash, or not this turn', () => {
    const enc = place({ 'goblin-1': { x: 3, y: 5 }, 'goblin-2': { x: 12, y: 5 } });
    const text = buildPrompt(viewOf(brennaSheet(), enc))[1]?.content ?? '';
    expect(text).toContain('health | Longsword (5 ft) reach):');
    expect(lineOf(text, 'goblin-1')).toEndWith('| in reach');
    expect(lineOf(text, 'goblin-2')).toEndWith('| only with Dash: move to 11,5 (45 ft)');
    const walk = buildPrompt(viewOf(brennaSheet(), place({ 'goblin-2': { x: 8, y: 5 } })))[1]?.content ?? '';
    expect(lineOf(walk, 'goblin-2')).toEndWith('| move to 7,5 (25 ft)');
    const far = buildPrompt(viewOf(brennaSheet(), place({ 'goblin-2': { x: 19, y: 11 } })))[1]?.content ?? '';
    expect(lineOf(far, 'goblin-2')).toEndWith('| too far this turn');
  });

  test('allies get no reach text, and a wizard with no melee attack gets no column', () => {
    const text = buildPrompt(viewOf(brennaSheet()))[1]?.content ?? '';
    expect(lineOf(text, 'char-cli-pip')).toEndWith('| healthy');
    const pip = buildPrompt(viewOf(pipSheet()))[1]?.content ?? '';
    expect(pip).not.toContain('reach):');
    expect(pip).toContain('distance | health):');
  });

  test('the cell it names is a move the rules accept, and a melee attack from there passes the check', () => {
    const view = viewOf(brennaSheet(), place({ 'goblin-2': { x: 8, y: 5 } }));
    const r = checkDecision(view, { move: { x: 7, y: 5 }, action: { type: 'activity', activityId: 'act-srd14-wpn-longsword', targetId: 'goblin-2' } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.decision.warnings).toEqual([]);
  });

  test('a wall in the way: no cell within reach can be walked to', () => {
    const enc = place({ 'goblin-2': { x: 8, y: 5 } });
    enc.map!.terrainCells = Array.from({ length: 12 }, (_, y) => ({ x: 4, y, kind: 'wall' as const }));
    const text = buildPrompt(viewOf(brennaSheet(), enc))[1]?.content ?? '';
    expect(lineOf(text, 'goblin-2')).toEndWith('| too far this turn');
  });

  test('the prompt stays small with a full table', () => {
    const enc = playerEncounter();
    const g = enc.combatants.find((c) => c.id === 'goblin-1')!;
    for (let i = 0; i < 8; i++) enc.combatants.push({ ...g, id: `wolf-${i}`, name: `Wolf ${i}`, x: 6 + i, y: 8 });
    const view = viewOf(brennaSheet(), enc);
    view.log.push(...Array.from({ length: 8 }, (_, i) => `Wolf ${i}: Bite misses Brenna with a long line of text to fill the log.`));
    expect(buildPrompt(view)[1]?.content.length).toBeLessThan(2600);
  });
});

describe('area actions: what each would catch', () => {
  function pack(extra: Array<{ id: string; x: number; y: number }> = []) {
    const enc = playerEncounter();
    const goblin = enc.combatants.find((c) => c.id === 'goblin-1')!;
    enc.combatants = enc.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, x: 4, y: 7 } : c.id === 'goblin-2' ? { ...c, x: 4, y: 8 } : c));
    for (const e of extra) enc.combatants.push({ ...goblin, id: e.id, name: e.id.replace('-', ' '), x: e.x, y: e.y });
    return enc;
  }

  test('the prompt lists the foes a cone would catch from here, with the answer that names them', () => {
    const text = buildPrompt(viewOf(pipSheet(), pack([{ id: 'wolf-9', x: 9, y: 7 }])))[1]?.content ?? '';
    const line = text.split('\n').find((l) => l.startsWith('- Burning Hands (15 ft cone from you) would catch')) ?? '';
    expect(line).toContain('would catch Goblin 1, Goblin 2');
    expect(line).not.toContain('wolf 9'); // 35 ft away: outside the cone
    expect(line).toContain('{"targetId":"goblin-1","targetIds":["goblin-1","goblin-2"]}');
  });

  test('says so when nothing would be caught, and when an ally is in the cone', () => {
    const far = pack();
    far.combatants = far.combatants.map((c) => (c.id === 'goblin-1' ? { ...c, x: 12, y: 7 } : c.id === 'goblin-2' ? { ...c, x: 12, y: 8 } : c));
    expect(buildPrompt(viewOf(pipSheet(), far))[1]?.content).toContain('- Burning Hands (15 ft cone from you) would catch no foe from here.');
    const mixed = pack();
    mixed.combatants = mixed.combatants.map((c) => (c.id === 'char-cli-brenna' ? { ...c, x: 3, y: 7 } : c));
    expect(buildPrompt(viewOf(pipSheet(), mixed))[1]?.content).toMatch(/would catch Goblin 1, Goblin 2; also ally Brenna Ashford: /);
  });

  test('a prompt without an area action has no catch lines', () => {
    expect(buildPrompt(viewOf(brennaSheet()))[1]?.content).not.toContain('would catch');
  });

  test('a sphere is aimed where it catches most foes', () => {
    const view = viewOf(pipSheet(), pack([{ id: 'wolf-9', x: 9, y: 7 }, { id: 'wolf-8', x: 8, y: 7 }, { id: 'wolf-7', x: 9, y: 8 }]));
    const base = view.activities.find((a) => a.id === 'act-srd14-spl-burning-hands')!;
    const fireball = { ...base, name: 'Fireball', description: 'Each creature in a 10-foot-radius sphere centered on that point makes a save.', spellMeta: { ...base.spellMeta!, range: '150 feet' } };
    const text = buildPrompt({ ...view, activities: [fireball] })[1]?.content ?? '';
    // three wolves are within 10 ft of wolf 8, the goblins only two of each other: aim at wolf 8
    expect(text).toMatch(/Fireball \(10 ft sphere\) would catch wolf 8, wolf 9, wolf 7/);
  });

  test('a comma-joined targetId is read as a list of ids', () => {
    const r = parseDecision('{"action":{"type":"activity","activityId":"a","targetId":"goblin-1, goblin-2;goblin-3"}}');
    expect(r).toEqual({ ok: true, decision: { action: { type: 'activity', activityId: 'a', targetId: 'goblin-1', targetIds: ['goblin-1', 'goblin-2', 'goblin-3'] } } });
  });

  test('needs_target on an area action suggests the full targetIds list; a single-target action keeps the plain hint', () => {
    const view = viewOf(pipSheet(), pack());
    const r = checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-spl-burning-hands' } });
    if (r.ok) throw new Error('expected a rejection');
    expect(r.error.code).toBe('needs_target');
    expect(r.error.hint).toContain('{"targetId":"goblin-1","targetIds":["goblin-1","goblin-2"]}');
    const bolt = checkDecision(view, { action: { type: 'activity', activityId: 'act-srd14-spl-fire-bolt' } });
    if (bolt.ok) throw new Error('expected a rejection');
    expect(bolt.error.hint).toBe('Name a targetId from the list.');
  });

  test('the prompt with four foes caught stays small', () => {
    const view = viewOf(pipSheet(), pack([{ id: 'wolf-3', x: 3, y: 8 }, { id: 'wolf-4', x: 3, y: 6 }]));
    view.log.push(...Array.from({ length: 8 }, (_, i) => `Wolf ${i}: Bite misses Pip with a long line of text to fill the log.`));
    const text = buildPrompt(view)[1]?.content ?? '';
    expect(text).toContain('Goblin 1, Goblin 2');
    expect(text.length).toBeLessThan(2600);
    expect(buildPrompt(view, { short: true })[1]?.content.length).toBeLessThan(text.length);
  });
});
