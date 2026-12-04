/** What a seat knows about the table: the latest encounter, its claimed token, the public log and its own sheet. */
import { computeCharacterSheet } from '../../../src/engine/rules-math';
import { healthBandOf } from '../../../src/engine/live-redact';
import type { RawCharacterState, ResolvedCharacterSheet } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode, HealthBand } from '../../../src/types/combat';

export const LOG_KEEP = 60;

export class TableState {
  character: RawCharacterState;
  encounter: CombatEncounterState | null = null;
  /** The token id the host has for this seat (from the snapshot), or one this seat found itself. */
  claim: string | null = null;
  /** Public lines, oldest first. */
  log: string[] = [];
  private sheetCache: { key: string; sheet: ResolvedCharacterSheet } | null = null;

  constructor(character: RawCharacterState) {
    this.character = structuredClone(character);
  }

  setEncounter(enc: CombatEncounterState, yourClaim?: string | null) {
    this.encounter = enc;
    if (yourClaim !== undefined && yourClaim !== null && enc.combatants.some((c) => c.id === yourClaim)) this.claim = yourClaim;
    const found = this.findToken();
    if (found) this.claim = found.id;
  }

  /** The PC token for this character: the claimed one, else by id, characterId or name (like the browser player). */
  findToken(): CombatantNode | undefined {
    const list = this.encounter?.combatants ?? [];
    const claimed = this.claim ? list.find((c) => c.id === this.claim) : undefined;
    if (claimed) return claimed;
    return list.find(
      (c) => c.kind === 'pc' && (c.id === this.character.id || c.characterId === this.character.id || c.name.toLowerCase() === this.character.name.toLowerCase())
    );
  }

  me(): CombatantNode | undefined {
    return this.findToken();
  }

  applyPlayerSync(characterId: string, hp: RawCharacterState['hp'], conditions: string[]) {
    if (characterId !== this.character.id) return;
    this.character = { ...this.character, hp, conditions };
  }

  pushLog(line: string) {
    this.log.push(line.length > 400 ? `${line.slice(0, 397)}...` : line);
    if (this.log.length > LOG_KEEP) this.log.splice(0, this.log.length - LOG_KEEP);
  }

  /** The sheet with hp and conditions taken from this seat's token (the DM's numbers are the truth). */
  sheet(): ResolvedCharacterSheet {
    const me = this.me();
    const raw: RawCharacterState = me ? { ...this.character, hp: { ...me.hp }, conditions: [...me.conditions] } : this.character;
    const key = JSON.stringify([raw.hp, raw.conditions, raw.resources, raw.items.length]);
    if (this.sheetCache?.key === key) return this.sheetCache.sheet;
    const sheet = computeCharacterSheet(raw);
    this.sheetCache = { key, sheet };
    return sheet;
  }

  /**
   * Has the fight begun? Before initiative is rolled the order is provisional and its first token only looks active.
   * The host says so with `initiativeRolled`; a host that does not send it is read from what only a started fight has:
   * a round above 1, or a "Turn started" line in the encounter log.
   */
  combatStarted(): boolean {
    const enc = this.encounter;
    if (!enc) return false;
    if (enc.initiativeRolled === true) return true;
    if (enc.initiativeRolled === false) return false;
    return enc.round > 1 || enc.log.some((l) => l.message.startsWith('Turn started'));
  }

  /** Names this seat's turn (encounter, round, token) when it is its turn, else null. The index is not used: a hidden token earlier in the order shifts it. */
  myTurnKey(): string | null {
    const enc = this.encounter;
    const me = this.me();
    if (!enc || !me || !this.combatStarted()) return null;
    const active = enc.combatants[enc.activeTurnIndex];
    return active && active.id === me.id ? `${enc.id}:${enc.round}:${me.id}` : null;
  }
}

/** A word for a combatant's health; PCs have numbers, monsters only a band. */
export function healthWord(c: CombatantNode): HealthBand {
  if (c.healthBand) return c.healthBand;
  return healthBandOf(c.hp.current, c.hp.max);
}
