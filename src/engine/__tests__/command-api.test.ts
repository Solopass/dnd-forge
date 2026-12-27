import { describe, expect, it, vi } from 'vitest';
import {
  COMMAND_EXAMPLES,
  COMMAND_LIMITS,
  checkCommandPermission,
  parseCommandScript,
  runCommands,
  type CommandHandlers,
} from '../command-api';
import { makeScriptMacro, sanitizeMacros } from '../character-macros';

function makeHandlers(): CommandHandlers {
  return {
    resolveTokenId: (ref) => (!ref || ref === 'self' ? 'pc-1' : ref),
    roll: vi.fn(),
    log: vi.fn(),
    dash: vi.fn(),
    disengage: vi.fn(),
    dodge: vi.fn(),
    help: vi.fn(),
    hide: vi.fn(),
    utilize: vi.fn(),
    endTurn: vi.fn(),
    moveToken: vi.fn(),
    setElevation: vi.fn(),
    mount: vi.fn(),
    dismount: vi.fn(),
    setMountControl: vi.fn(),
    holdBreath: vi.fn(),
    surfaceBreath: vi.fn(),
    toggleCondition: vi.fn(),
    adjustHp: vi.fn(),
    resolveRepeatSave: vi.fn(),
    setHouseRule: vi.fn(),
    sleep: async () => undefined,
  };
}

describe('command-api parser', () => {
  it('parses line-by-line DSL scripts with comments and quoted args', () => {
    const res = parseCommandScript(`
      # prep turn
      hold_breath self
      dodge self
      roll 1d20+5 "Stealth check"
      log "Ducking behind cover"
    `);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.commands).toEqual([
      { type: 'hold_breath', tokenId: 'self' },
      { type: 'dodge', tokenId: 'self' },
      { type: 'roll', expr: '1d20+5', label: 'Stealth check' },
      { type: 'log', message: 'Ducking behind cover' },
    ]);
  });

  it('parses JSON array scripts and validates built-in examples', () => {
    const jsonRes = parseCommandScript(JSON.stringify([{ type: 'move_token', tokenId: 'self', x: 3, y: 4 }, { type: 'end_turn' }]));
    expect(jsonRes.ok).toBe(true);
    for (const ex of COMMAND_EXAMPLES) {
      expect(parseCommandScript(ex.script).ok).toBe(true);
    }
  });

  it('rejects unknown commands, unclosed quotes, invalid house rules, and oversized scripts', () => {
    expect(parseCommandScript('dance self').ok).toBe(false);
    expect(parseCommandScript('log "oops').ok).toBe(false);
    expect(parseCommandScript('rule repeatSavePrompts invalid_val').ok).toBe(false);
    const tooMany = Array.from({ length: COMMAND_LIMITS.maxSteps + 1 }, () => 'dodge').join('\n');
    expect(parseCommandScript(tooMany).ok).toBe(false);
  });
});

describe('command-api permissions & runner', () => {
  it('scopes Live Table players to their own token and blocks DM-only commands', () => {
    const ctx = { liveRole: 'player' as const, ownedTokenId: 'pc-1' };
    expect(checkCommandPermission({ type: 'hold_breath', tokenId: 'self' }, ctx).ok).toBe(true);
    expect(checkCommandPermission({ type: 'hold_breath', tokenId: 'goblin-1' }, ctx).ok).toBe(false);
    expect(checkCommandPermission({ type: 'set_house_rule', key: 'repeatSavePrompts', value: 'auto' }, ctx).ok).toBe(false);
    expect(checkCommandPermission({ type: 'resolve_repeat_save', promptId: 'p1', outcome: 'pass' }, ctx).ok).toBe(false);
    expect(checkCommandPermission({ type: 'hold_breath', tokenId: 'self' }, { liveRole: 'player', ownedTokenId: '' }).ok).toBe(false);
  });

  it('runs commands sequentially, stops on permission error by default, and respects abort signal', async () => {
    const handlers = makeHandlers();
    const res = await runCommands(
      [
        { type: 'hold_breath', tokenId: 'self' },
        { type: 'set_house_rule', key: 'repeatSavePrompts', value: 'prompt_pcs' },
        { type: 'dodge', tokenId: 'self' },
      ],
      handlers,
      { liveRole: 'player', ownedTokenId: 'pc-1' }
    );
    expect(res.ok).toBe(false);
    expect(res.executed).toBe(1);
    expect(res.failedAt).toBe(1);
    expect(handlers.holdBreath).toHaveBeenCalledWith('pc-1');
    expect(handlers.setHouseRule).not.toHaveBeenCalled();
    expect(handlers.dodge).not.toHaveBeenCalled();

    const controller = new AbortController();
    controller.abort();
    const aborted = await runCommands([{ type: 'dodge', tokenId: 'self' }], makeHandlers(), { liveRole: 'none', ownedTokenId: 'pc-1' }, { signal: controller.signal });
    expect(aborted.aborted).toBe(true);
    expect(aborted.executed).toBe(0);
  });

  it('preserves script macros in makeScriptMacro and sanitizeMacros alongside dice macros', () => {
    const made = makeScriptMacro('m-script', 'Brace', 'hold_breath self\ndodge self');
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const cleaned = sanitizeMacros([
      { id: 'm-dice', label: 'Sneak', expr: '3d6' },
      made.macro,
      { id: 'm-bad', label: 'Bad', script: 'not_a_cmd' },
    ]);
    expect(cleaned).toHaveLength(2);
    expect(cleaned?.[0]?.expr).toBe('3d6');
    expect(cleaned?.[1]?.script).toContain('hold_breath self');
  });

  it('returns aborted when cancelled during a wait step', async () => {
    const controller = new AbortController();
    const handlers = makeHandlers();
    const promise = runCommands(
      [{ type: 'wait', ms: 5000 }],
      handlers,
      { liveRole: 'none', ownedTokenId: 'pc-1' },
      { signal: controller.signal }
    );
    controller.abort();
    const res = await promise;
    expect(res.ok).toBe(false);
    expect(res.aborted).toBe(true);
    expect(res.executed).toBe(0);
    expect(res.failedAt).toBe(0);
  });

  it('resolves character aliases before checking player permissions in runCommands', async () => {
    const handlers = makeHandlers();
    handlers.resolveTokenId = vi.fn((ref) => {
      if (!ref || ref === 'self' || ref === 'Aria') return 'pc-1';
      if (ref === 'Goblin') return 'gob-1';
      return ref;
    });

    const allowed = await runCommands(
      [{ type: 'hold_breath', tokenId: 'Aria' }],
      handlers,
      { liveRole: 'player', ownedTokenId: 'pc-1' }
    );
    expect(allowed.ok).toBe(true);
    expect(handlers.holdBreath).toHaveBeenCalledWith('pc-1');

    const blocked = await runCommands(
      [{ type: 'hold_breath', tokenId: 'Goblin' }],
      handlers,
      { liveRole: 'player', ownedTokenId: 'pc-1' }
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.executed).toBe(0);
    expect(blocked.failedAt).toBe(0);
  });
});
