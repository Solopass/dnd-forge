/**
 * Live Table wire protocol: validation of every received message and chunking of large ones.
 * Everything that arrives from a peer is untrusted; `parseLiveTableMessage` is the only door in.
 * Pure engine file: no React, no storage, no network.
 */
import { cleanHitSave } from './hit-save';
import { cleanInflicts } from './save-conditions';
import { cleanAffects } from './creature-types';
import { AI_ACTION_TYPES, AI_MODES, LIVE_COMBAT_ACTIONS, SEAT_NOTICE_CODES, isValidRawCharacter } from './live-sync';
import type { AiMode, AiProposalAction, LiveCombatActionKind, LiveTableMessage } from './live-sync';
import type { LiveShopItem } from './live-types';
import type { PartyStashOp } from './party-stash';
import type { CombatEncounterState, CombatantNode, MapLight } from '../types/combat';
import { isHealthBand, standInHpForBand } from './live-redact';
import type { RollCard, RollCardDamage } from './game-log';

/** A serialized message longer than this is sent as chunks. */
export const CHUNK_THRESHOLD = 16 * 1024;
/** Characters of the serialized message carried by one chunk. */
export const CHUNK_SLICE = 8 * 1024;
/** Largest reassembled message we accept. */
export const MAX_MESSAGE_CHARS = 8 * 1024 * 1024;
/** Incomplete chunked messages are dropped after this long. */
export const CHUNK_TTL_MS = 30_000;
const MAX_CHUNKS = Math.ceil(MAX_MESSAGE_CHARS / CHUNK_SLICE) + 2;
const MAX_PARTIALS = 8;

const ID_MAX = 120;
const NAME_MAX = 80;
const TEXT_MAX = 4000;
const BODY_MAX = 200_000;
const IMAGE_MAX = 6 * 1024 * 1024;
/** AI proposal limits. */
const AI_SUMMARY_MAX = 500;
const AI_ID_MAX = 80;
const AI_NOTE_MAX = 300;
const AI_COORD_MAX = 500;
const NOTICE_MAX = 300;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const optNum = (v: unknown): number | undefined | null => (v === undefined ? undefined : num(v));
const strList = (v: unknown, maxItems: number, maxLen: number): string[] | null => {
  if (!Array.isArray(v) || v.length > maxItems) return null;
  const out: string[] = [];
  for (const item of v) {
    if (typeof item !== 'string' || item.length > maxLen) return null;
    out.push(item);
  }
  return out;
};
const arrOfObjects = (v: unknown, maxItems: number): boolean =>
  Array.isArray(v) && v.length <= maxItems && v.every(isObj);

export function isEncounterShape(v: unknown): boolean {
  if (!isObj(v)) return false;
  return (
    typeof v['id'] === 'string' &&
    typeof v['name'] === 'string' &&
    num(v['round']) !== null &&
    num(v['activeTurnIndex']) !== null &&
    arrOfObjects(v['combatants'], 500) &&
    (v['combatants'] as Array<Record<string, unknown>>).every((c) => typeof c['id'] === 'string' && typeof c['name'] === 'string') &&
    Array.isArray(v['activeEffects']) &&
    Array.isArray(v['log']) &&
    (v['map'] === undefined || isObj(v['map']))
  );
}

/**
 * A combatant the DM redacted arrives with a `healthBand` and no hp/ac. Give it stand-in numbers that match
 * the band (so label, bar and "down" checks keep working) and drop a band value that is not one of ours.
 * Real hp and ac from a peer are kept as they are (player characters).
 */
const MAP_LIGHTS_MAX = 100;
const MAP_LIGHT_FEET_MAX = 300;

/**
 * The lighting fields of a received map: `ambientLight` must be one of ours, `lights` is capped, every light
 * is checked field by field and a malformed one is dropped (not repaired).
 */
export function cleanReceivedMapLighting(map: Record<string, unknown>): Record<string, unknown> {
  const { ambientLight, lights, ...rest } = map;
  const out: Record<string, unknown> = { ...rest };
  if (ambientLight === 'bright' || ambientLight === 'dim' || ambientLight === 'dark') out['ambientLight'] = ambientLight;
  if (Array.isArray(lights)) {
    const clean: MapLight[] = [];
    for (const l of lights.slice(0, MAP_LIGHTS_MAX)) {
      if (!isObj(l)) continue;
      const id = str(l['id'], ID_MAX);
      const x = num(l['x']);
      const y = num(l['y']);
      const bright = num(l['brightFeet']);
      const dim = num(l['dimFeet']);
      if (id === null || x === null || y === null || bright === null || dim === null) continue;
      if (x < 0 || x > 200 || y < 0 || y > 200) continue;
      const rawColor = l['color'];
      const color =
        typeof rawColor === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(rawColor.trim())
          ? rawColor.trim().toLowerCase()
          : undefined;
      const flicker = typeof l['flicker'] === 'boolean' ? l['flicker'] : undefined;
      clean.push({
        id,
        x: Math.round(x),
        y: Math.round(y),
        brightFeet: Math.max(0, Math.min(MAP_LIGHT_FEET_MAX, bright)),
        dimFeet: Math.max(0, Math.min(MAP_LIGHT_FEET_MAX, dim)),
        ...(color ? { color } : {}),
        ...(flicker !== undefined ? { flicker } : {}),
      });
    }
    out['lights'] = clean;
  }
  return out;
}

/** `darkvisionFeet` must be a finite number: it is capped to 0..300 and rounded to 5, anything else is dropped. */
function cleanReceivedDarkvision(c: Record<string, unknown>): Record<string, unknown> {
  if (!('darkvisionFeet' in c)) return c;
  const { darkvisionFeet, ...rest } = c;
  const feet = num(darkvisionFeet);
  if (feet === null || feet <= 0) return rest;
  return { ...rest, darkvisionFeet: Math.min(MAP_LIGHT_FEET_MAX, Math.round(feet / 5) * 5) };
}

function cleanReceivedEncounter(raw: unknown): CombatEncounterState {
  const enc = raw as CombatEncounterState;
  const combatants = (enc.combatants as unknown as Array<Record<string, unknown>>).map((c0) => {
    const c = cleanReceivedDarkvision(c0);
    for (const flag of ['raging', 'disengaged', 'dodging', 'hasSentinel', 'helped'] as const) {
      if (c[flag] !== undefined && typeof c[flag] !== 'boolean') delete c[flag];
    }
    if (c['grappledById'] !== undefined && str(c['grappledById'], ID_MAX) === null) delete c['grappledById'];
    if (c['elevationFeet'] !== undefined) {
      const elev = num(c['elevationFeet']);
      if (elev === null) delete c['elevationFeet'];
      else c['elevationFeet'] = Math.max(0, Math.min(1000, Math.round(elev)));
    }
    if (c['movementUsedFeet'] !== undefined) {
      const used = num(c['movementUsedFeet']);
      if (used === null || used < 0) delete c['movementUsedFeet'];
      else c['movementUsedFeet'] = Math.min(1000, Math.round(used));
    }
    if (c['readiedAction'] !== undefined) {
      const ra = c['readiedAction'];
      if (!isObj(ra) || str(ra['trigger'], AI_SUMMARY_MAX) === null || str(ra['description'], AI_SUMMARY_MAX) === null) {
        delete c['readiedAction'];
      }
    }
    const band = c['healthBand'];
    if (band === undefined) return c;
    if (!isHealthBand(band)) {
      const { healthBand: _drop, ...rest } = c;
      void _drop;
      return rest;
    }
    const hasHp = isObj(c['hp']) && num((c['hp'] as Record<string, unknown>)['current']) !== null;
    return { ...c, ...(hasHp ? {} : { hp: standInHpForBand(band) }), ...(num(c['ac']) === null ? { ac: 0 } : {}) };
  });
  const map = isObj(enc.map) ? (cleanReceivedMapLighting(enc.map as unknown as Record<string, unknown>) as unknown as CombatEncounterState['map']) : enc.map;
  // only a real boolean survives: it tells a seat whether the fight has begun
  const { initiativeRolled: started, ...rest } = enc;
  return { ...rest, ...(typeof started === 'boolean' ? { initiativeRolled: started } : {}), combatants: combatants as unknown as CombatantNode[], ...(map !== undefined ? { map } : {}) };
}

function isActivityShape(v: unknown): boolean {
  return isObj(v) && typeof v['id'] === 'string' && typeof v['name'] === 'string' && typeof v['type'] === 'string';
}

/** The host rolls a hit save and applies conditions, so a player's attack or spell carries them only when well formed; the attack always passes. */
function withCleanHitSave(activity: unknown): unknown {
  if (!isObj(activity) || (activity['hitSave'] === undefined && activity['inflicts'] === undefined && activity['affects'] === undefined)) return activity;
  const { hitSave, inflicts, affects, ...rest } = activity;
  const save = cleanHitSave(hitSave);
  const conditions = cleanInflicts(inflicts);
  return { ...rest, ...('value' in save ? { hitSave: save.value } : {}), ...('value' in conditions ? { inflicts: conditions.value } : {}), ...(cleanAffects(affects) ? { affects: cleanAffects(affects) } : {}) };
}

function isStashShape(v: unknown): boolean {
  return arrOfObjects(v, 500) && (v as Array<Record<string, unknown>>).every((e) => typeof e['id'] === 'string' && typeof e['name'] === 'string');
}

function cleanStashOps(v: unknown): PartyStashOp[] | null {
  if (!Array.isArray(v) || v.length > 200) return null;
  const out: PartyStashOp[] = [];
  for (const o of v) {
    if (!isObj(o)) return null;
    const id = str(o['id'], ID_MAX);
    const name = str(o['name'], 200);
    const category = str(o['category'], 40);
    const delta = num(o['delta']);
    if (id === null || name === null || category === null || delta === null || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) return null;
    if (o['item'] !== undefined && !isStashShape([o['item']])) return null;
    out.push({ id, name, category: category as PartyStashOp['category'], delta, ...(o['item'] !== undefined ? { item: o['item'] as never } : {}) });
  }
  return out;
}

function isHpShape(v: unknown): boolean {
  return isObj(v) && num(v['current']) !== null && num(v['max']) !== null;
}

function isImageUrl(v: unknown): v is string {
  return typeof v === 'string' && v.length <= IMAGE_MAX && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(v);
}

function cleanSharedShop(v: unknown): { shopId: string; name: string; priceModPct: number; items: LiveShopItem[] } | null {
  if (!isObj(v)) return null;
  const shopId = str(v['shopId'], ID_MAX);
  const name = str(v['name'], 120);
  const priceModPct = num(v['priceModPct']);
  const rawItems = v['items'];
  if (shopId === null || shopId === '' || name === null || name === '' || priceModPct === null) return null;
  if (!Array.isArray(rawItems) || rawItems.length > 200) return null;
  const items: LiveShopItem[] = [];
  for (const it of rawItems) {
    if (!isObj(it)) return null;
    const id = str(it['id'], ID_MAX);
    const itemName = str(it['name'], 120);
    const category = str(it['category'], 60);
    const priceGp = num(it['priceGp']);
    const stock = num(it['stock']);
    const rarity = it['rarity'] === undefined ? undefined : str(it['rarity'], 40);
    const notes = it['notes'] === undefined ? undefined : str(it['notes'], 300);
    if (id === null || itemName === null || category === null || priceGp === null || stock === null || rarity === null || notes === null) return null;
    if (priceGp < 0 || !Number.isInteger(stock) || stock < 0) return null;
    items.push({
      id,
      name: itemName,
      category,
      priceGp: Math.round(priceGp),
      stock,
      ...(rarity !== undefined ? { rarity } : {}),
      ...(notes !== undefined ? { notes } : {}),
    });
  }
  return { shopId, name, priceModPct: Math.max(-90, Math.min(500, Math.round(priceModPct))), items };
}

function cleanHandout(v: unknown): { id: string; title: string; summary: string; body: string; imageDataUrl?: string } | null {
  if (!isObj(v)) return null;
  const id = str(v['id'], ID_MAX);
  const title = str(v['title'], 300);
  const summary = str(v['summary'], TEXT_MAX);
  const body = str(v['body'], BODY_MAX);
  const image = v['imageDataUrl'];
  if (id === null || title === null || summary === null || body === null) return null;
  if (image !== undefined && !isImageUrl(image)) return null;
  return { id, title, summary, body, ...(image !== undefined ? { imageDataUrl: image } : {}) };
}

function cleanPacks(v: unknown): Array<{ owner: string; repo: string; sha: string }> | null {
  if (!arrOfObjects(v, 50)) return null;
  const out: Array<{ owner: string; repo: string; sha: string }> = [];
  for (const p of v as Array<Record<string, unknown>>) {
    const owner = str(p['owner'], 100);
    const repo = str(p['repo'], 100);
    const sha = str(p['sha'], 100);
    if (owner === null || repo === null || sha === null) return null;
    out.push({ owner, repo, sha });
  }
  return out;
}

const CARD_ROLLS_MAX = 20;
/** A player's attack bonus add-on: up to 12 terms like +1d4, +d6 or +2 (dice counts to 99, sides to 999). Nothing else is rolled from a message. */
const ATTACK_BONUS_EXPR = /^(?:[+-](?:\d{1,2}|\d{0,2}d\d{1,3})){1,12}$/i;
/** The add-on without spaces (a pack may write "1d4 + 2"), or undefined when it is not plain dice math. */
function cleanAttackBonus(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length > 200) return undefined;
  const expr = v.replace(/\s+/g, '');
  return ATTACK_BONUS_EXPR.test(expr) ? expr : undefined;
}
/** Cause names for a card: short strings only, at most six a side. */
function cleanModeCauses(v: unknown): { advantage: string[]; disadvantage: string[] } | undefined {
  if (!isObj(v)) return undefined;
  const side = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 60).slice(0, 6) : [];
  const advantage = side(v['advantage']);
  const disadvantage = side(v['disadvantage']);
  return advantage.length + disadvantage.length > 0 ? { advantage, disadvantage } : undefined;
}
const isMode = (v: unknown): v is RollCard['mode'] => v === 'normal' || v === 'advantage' || v === 'disadvantage';
const intList = (v: unknown): number[] | null => {
  if (!Array.isArray(v) || v.length > CARD_ROLLS_MAX) return null;
  const out: number[] = [];
  for (const n of v) {
    const k = num(n);
    if (k === null) return null;
    out.push(k);
  }
  return out;
};

/** Cleans a received roll card field by field. `undefined` = no card; `null` = malformed card (the message is dropped). */
export function cleanRollCard(raw: unknown): RollCard | undefined | null {
  if (raw === undefined) return undefined;
  if (!isObj(raw)) return null;
  const label = str(raw['label'], 200);
  const total = num(raw['total']);
  if (label === null || total === null || !isMode(raw['mode'])) return null;
  const card: RollCard = { label, mode: raw['mode'], total };
  if (raw['d20'] !== undefined) {
    if (!isObj(raw['d20'])) return null;
    const kept = intList(raw['d20']['kept']);
    const dropped = intList(raw['d20']['dropped']);
    if (!kept || !dropped) return null;
    card.d20 = { kept, dropped };
  }
  if (raw['expression'] !== undefined) {
    const e = str(raw['expression'], 200);
    if (e === null) return null;
    card.expression = e;
  }
  if (raw['crit'] === true) card.crit = true;
  if (raw['fumble'] === true) card.fumble = true;
  if (raw['attack'] !== undefined) {
    if (!isObj(raw['attack'])) return null;
    const t = num(raw['attack']['total']);
    const vsAc = optNum(raw['attack']['vsAc']);
    const hit = raw['attack']['hit'];
    if (t === null || vsAc === null || (hit !== undefined && typeof hit !== 'boolean')) return null;
    card.attack = { total: t, ...(vsAc !== undefined ? { vsAc } : {}), ...(hit !== undefined ? { hit } : {}) };
  }
  if (raw['damage'] !== undefined) {
    const list = raw['damage'];
    if (!Array.isArray(list) || list.length > CARD_ROLLS_MAX) return null;
    const damage: RollCardDamage[] = [];
    for (const d of list) {
      if (!isObj(d)) return null;
      const formula = str(d['formula'], 200);
      const t = num(d['total']);
      const type = d['type'] === undefined ? undefined : str(d['type'], 60);
      if (formula === null || t === null || type === null) return null;
      damage.push({ formula, total: t, ...(type !== undefined ? { type } : {}), ...(d['crit'] === true ? { crit: true } : {}) });
    }
    card.damage = damage;
  }
  if (raw['breakdown'] !== undefined) {
    const line = str(raw['breakdown'], 200);
    if (line === null) return null;
    if (line !== '') card.breakdown = line;
  }
  if (raw['notes'] !== undefined) {
    const notes = strList(raw['notes'], CARD_ROLLS_MAX, 120);
    if (!notes) return null;
    card.notes = notes;
  }
  return card;
}

/** The small action object of an `ai_proposal`: known type, optional ids, optional integer move. Unknown keys are dropped. */
function cleanAiAction(v: unknown): AiProposalAction | null {
  if (!isObj(v)) return null;
  const type = AI_ACTION_TYPES.find((t) => t === v['type']);
  if (!type) return null;
  const out: AiProposalAction = { type };
  for (const key of ['activityId', 'targetId'] as const) {
    if (v[key] === undefined) continue;
    const id = str(v[key], AI_ID_MAX);
    if (id === null || id === '') return null;
    out[key] = id;
  }
  if (v['move'] !== undefined) {
    const m = v['move'];
    if (!isObj(m)) return null;
    const x = m['x'];
    const y = m['y'];
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y)) return null;
    if (x < 0 || y < 0 || x > AI_COORD_MAX || y > AI_COORD_MAX) return null;
    out.move = { x, y };
  }
  return out;
}

type Parsed = LiveTableMessage | null;

/** Validates one raw (already JSON-parsed) message. Returns a cleaned copy, or null if it is not a well-formed Live Table message. */
export function parseLiveTableMessage(raw: unknown): Parsed {
  if (!isObj(raw)) return null;
  const type = raw['type'];
  const senderId = str(raw['senderId'], ID_MAX);
  if (typeof type !== 'string' || !senderId) return null;
  const msgId = raw['msgId'] === undefined ? undefined : str(raw['msgId'], ID_MAX);
  if (msgId === null) return null;
  const base = { senderId, ...(msgId ? { msgId } : {}) };
  const senderName = str(raw['senderName'], NAME_MAX);

  switch (type) {
    case 'hello': {
      const role = raw['role'];
      if (senderName === null || (role !== 'host' && role !== 'player')) return null;
      const playerId = raw['playerId'] === undefined ? undefined : str(raw['playerId'], ID_MAX);
      if (playerId === null) return null;
      // an unknown client kind is ignored (treated as a browser), so a newer client can still say hello
      const client = raw['client'] === 'cli' || raw['client'] === 'browser' ? raw['client'] : undefined;
      return { type, ...base, senderName, role, ...(playerId ? { playerId } : {}), ...(client ? { client } : {}) };
    }
    case 'ai_control': {
      const seatId = str(raw['seatId'], ID_MAX);
      const mode = AI_MODES.find((m): m is AiMode => m === raw['mode']);
      if (seatId === null || seatId === '' || !mode) return null;
      return { type, ...base, seatId, mode };
    }
    case 'seat_notice': {
      const to = str(raw['to'], ID_MAX);
      const message = str(raw['message'], NOTICE_MAX);
      const code = SEAT_NOTICE_CODES.find((c) => c === raw['code']);
      if (to === null || to === '' || message === null || message === '' || !code) return null;
      return { type, ...base, to, code, message };
    }
    case 'turn_done': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (senderName === null || combatantId === null || combatantId === '') return null;
      return { type, ...base, senderName, combatantId };
    }
    case 'ai_proposal': {
      const proposalId = str(raw['proposalId'], AI_ID_MAX);
      const summary = str(raw['summary'], AI_SUMMARY_MAX);
      const action = cleanAiAction(raw['action']);
      if (senderName === null || proposalId === null || proposalId === '' || summary === null || action === null) return null;
      return { type, ...base, senderName, proposalId, summary, action };
    }
    case 'ai_decision': {
      const to = str(raw['to'], ID_MAX);
      const proposalId = str(raw['proposalId'], AI_ID_MAX);
      const note = raw['note'] === undefined ? undefined : str(raw['note'], AI_NOTE_MAX);
      if (to === null || to === '' || proposalId === null || proposalId === '' || typeof raw['approved'] !== 'boolean' || note === null) return null;
      return { type, ...base, to, proposalId, approved: raw['approved'], ...(note ? { note } : {}) };
    }
    case 'roll': {
      const text = str(raw['text'], TEXT_MAX);
      const tone = raw['tone'];
      const timestamp = num(raw['timestamp']);
      if (senderName === null || text === null || timestamp === null) return null;
      if (tone !== 'roll' && tone !== 'crit' && tone !== 'info' && tone !== 'warn') return null;
      const card = cleanRollCard(raw['card']);
      if (card === null) return null;
      return { type, ...base, senderName, text, tone, timestamp, ...(card ? { card } : {}) };
    }
    case 'chat': {
      const text = str(raw['text'], TEXT_MAX);
      const timestamp = num(raw['timestamp']);
      if (senderName === null || text === null || timestamp === null) return null;
      return { type, ...base, senderName, text, timestamp };
    }
    case 'whisper': {
      const to = str(raw['to'], ID_MAX);
      const text = str(raw['text'], TEXT_MAX);
      const timestamp = num(raw['timestamp']);
      const card = cleanRollCard(raw['card']);
      if (senderName === null || to === null || to === '' || text === null || timestamp === null || card === null) return null;
      return { type, ...base, senderName, to, text, timestamp, ...(card ? { card } : {}) };
    }
    case 'card_dealt': {
      const to = str(raw['to'], ID_MAX);
      const deckName = str(raw['deckName'], 120);
      const timestamp = num(raw['timestamp']);
      const c = raw['card'];
      if (senderName === null || to === null || to === '' || deckName === null || timestamp === null) return null;
      if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
      const cardName = str((c as Record<string, unknown>)['name'], 120);
      const rawText = (c as Record<string, unknown>)['text'];
      const cardText = rawText === undefined ? undefined : str(rawText, 600);
      if (cardName === null || cardName === '' || cardText === null) return null;
      return { type, ...base, senderName, to, deckName, card: { name: cardName, ...(cardText ? { text: cardText } : {}) }, timestamp };
    }
    case 'encounter_state': {
      if (senderName === null || !isEncounterShape(raw['encounter'])) return null;
      return { type, ...base, senderName, encounter: cleanReceivedEncounter(raw['encounter']) };
    }
    case 'player_sync': {
      const characterId = str(raw['characterId'], ID_MAX);
      const ac = num(raw['ac']);
      const conditions = strList(raw['conditions'], 60, 80);
      const knownConditions = strList(raw['knownConditions'], 60, 80);
      const initiative = optNum(raw['initiative']);
      if (senderName === null || characterId === null || ac === null || !conditions || !isHpShape(raw['hp']) || initiative === null) return null;
      return { type, ...base, senderName, characterId, hp: raw['hp'] as never, ac, conditions, ...(knownConditions ? { knownConditions } : {}), ...(initiative !== undefined ? { initiative } : {}), ...(raw['shielded'] === true ? { shielded: true } : {}) };
    }
    case 'character_share': {
      if (senderName === null || !isValidRawCharacter(raw['character'])) return null;
      return { type, ...base, senderName, character: raw['character'] };
    }
    case 'ping': {
      const x = num(raw['x']);
      const y = num(raw['y']);
      const color = str(raw['color'], 40);
      const timestamp = num(raw['timestamp']);
      if (senderName === null || x === null || y === null || color === null || timestamp === null) return null;
      return { type, ...base, senderName, x, y, color, timestamp };
    }
    case 'handout_show': {
      const h = cleanHandout(raw);
      if (senderName === null || !h) return null;
      return { type, ...base, senderName, ...h };
    }
    case 'handout_hide':
      return { type, ...base };
    case 'shop_show': {
      const shop = cleanSharedShop(raw);
      if (senderName === null || !shop) return null;
      return { type, ...base, senderName, ...shop };
    }
    case 'shop_hide':
      return { type, ...base };
    case 'shop_buy_request': {
      const shopId = str(raw['shopId'], ID_MAX);
      const itemId = str(raw['itemId'], ID_MAX);
      const itemName = str(raw['itemName'], 120);
      const priceGp = num(raw['priceGp']);
      if (senderName === null || shopId === null || shopId === '' || itemId === null || itemId === '' || itemName === null || itemName === '' || priceGp === null || priceGp < 0) return null;
      return { type, ...base, senderName, shopId, itemId, itemName, priceGp: Math.round(priceGp) };
    }
    case 'roll_request': {
      const id = str(raw['id'], ID_MAX);
      const label = str(raw['label'], 200);
      const kind = raw['kind'];
      const abilityOrSkill = str(raw['abilityOrSkill'], 80);
      const dc = optNum(raw['dc']);
      if (senderName === null || id === null || label === null || abilityOrSkill === null || dc === null) return null;
      if (kind !== 'check' && kind !== 'save') return null;
      return { type, ...base, senderName, id, label, kind, abilityOrSkill, ...(dc !== undefined ? { dc } : {}) };
    }
    case 'initiative_alert': {
      const encounterName = str(raw['encounterName'], 200);
      const timestamp = num(raw['timestamp']);
      const soundUrl = raw['soundUrl'] === undefined ? undefined : str(raw['soundUrl'], 2000);
      if (senderName === null || encounterName === null || timestamp === null || soundUrl === null) return null;
      return { type, ...base, senderName, encounterName, timestamp, ...(soundUrl !== undefined ? { soundUrl } : {}) };
    }
    case 'token_move': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      const x = num(raw['x']);
      const y = num(raw['y']);
      const releaseGrapples =
        raw['releaseGrapples'] === undefined
          ? undefined
          : typeof raw['releaseGrapples'] === 'boolean'
            ? raw['releaseGrapples']
            : null;
      let path: Array<{ x: number; y: number }> | undefined;
      if (raw['path'] !== undefined) {
        if (!Array.isArray(raw['path']) || raw['path'].length > 20) return null;
        const parsed: Array<{ x: number; y: number }> = [];
        for (const pt of raw['path']) {
          if (!isObj(pt)) return null;
          const px = num(pt['x']);
          const py = num(pt['y']);
          if (px === null || py === null || !Number.isInteger(px) || !Number.isInteger(py) || px < 0 || px > 200 || py < 0 || py > 200) {
            return null;
          }
          parsed.push({ x: px, y: py });
        }
        path = parsed;
      }
      if (
        senderName === null ||
        combatantId === null ||
        x === null ||
        y === null ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        x > 200 ||
        y < 0 ||
        y > 200 ||
        releaseGrapples === null
      ) {
        return null;
      }
      return {
        type,
        ...base,
        senderName,
        combatantId,
        x,
        y,
        ...(releaseGrapples !== undefined ? { releaseGrapples } : {}),
        ...(path !== undefined ? { path } : {}),
      };
    }
    case 'session_marker': {
      const action = raw['action'];
      const sessionId = str(raw['sessionId'], ID_MAX);
      const number = num(raw['number']);
      const title = str(raw['title'], 200);
      const timestamp = num(raw['timestamp']);
      if (action !== 'start' && action !== 'end') return null;
      if (sessionId === null || sessionId === '' || number === null || !Number.isInteger(number) || number < 1 || number > 100_000) return null;
      if (title === null || timestamp === null) return null;
      return { type, ...base, action, sessionId, number, title, timestamp };
    }
    case 'door_toggle': {
      const x = num(raw['x']);
      const y = num(raw['y']);
      if (senderName === null || x === null || y === null || typeof raw['doorOpen'] !== 'boolean') return null;
      return { type, ...base, senderName, x, y, doorOpen: raw['doorOpen'] };
    }
    case 'conc_check': {
      const to = str(raw['to'], ID_MAX);
      const combatantId = str(raw['combatantId'], ID_MAX);
      const dc = num(raw['dc']);
      if (to === null || combatantId === null || dc === null || !Number.isInteger(dc) || dc < 1 || dc > 999) return null;
      return { type, ...base, to, combatantId, dc };
    }
    case 'death_hit': {
      const to = str(raw['to'], ID_MAX);
      const combatantId = str(raw['combatantId'], ID_MAX);
      const failures = num(raw['failures']);
      if (to === null || combatantId === null || failures === null || !Number.isInteger(failures) || failures < 1 || failures > 3) return null;
      return { type, ...base, to, combatantId, failures };
    }
    case 'conc_settled': {
      const to = str(raw['to'], ID_MAX);
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (to === null || combatantId === null || typeof raw['passed'] !== 'boolean') return null;
      return { type, ...base, to, combatantId, passed: raw['passed'] };
    }
    case 'conc_result': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (senderName === null || combatantId === null || typeof raw['passed'] !== 'boolean') return null;
      return { type, ...base, senderName, combatantId, passed: raw['passed'] };
    }
    case 'token_rage': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (senderName === null || combatantId === null || typeof raw['on'] !== 'boolean') return null;
      return { type, ...base, senderName, combatantId, on: raw['on'] };
    }
    case 'token_breath': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (senderName === null || combatantId === null || typeof raw['holding'] !== 'boolean') return null;
      const roundsRaw = raw['rounds'];
      if (roundsRaw !== undefined && (typeof roundsRaw !== 'number' || !Number.isFinite(roundsRaw) || roundsRaw < 1 || roundsRaw > 600)) return null;
      return {
        type,
        ...base,
        senderName,
        combatantId,
        holding: raw['holding'],
        ...(roundsRaw !== undefined ? { rounds: Math.round(roundsRaw) } : {}),
      };
    }
    case 'combat_action': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      const action = raw['action'];
      if (
        senderName === null ||
        combatantId === null ||
        typeof action !== 'string' ||
        !(LIVE_COMBAT_ACTIONS as readonly string[]).includes(action)
      ) {
        return null;
      }
      const targetId = raw['targetId'] === undefined ? undefined : str(raw['targetId'], ID_MAX);
      const trigger = raw['trigger'] === undefined ? undefined : str(raw['trigger'], AI_SUMMARY_MAX);
      const description = raw['description'] === undefined ? undefined : str(raw['description'], AI_SUMMARY_MAX);
      const didHit = raw['didHit'] === undefined ? undefined : typeof raw['didHit'] === 'boolean' ? raw['didHit'] : null;
      if (targetId === null || trigger === null || description === null || didHit === null) return null;
      return {
        type,
        ...base,
        senderName,
        combatantId,
        action: action as LiveCombatActionKind,
        ...(targetId !== undefined ? { targetId } : {}),
        ...(trigger !== undefined ? { trigger } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(didHit !== undefined ? { didHit } : {}),
      };
    }
    case 'token_light': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      const brightFeet = num(raw['brightFeet']);
      const dimFeet = num(raw['dimFeet']);
      if (senderName === null || combatantId === null || brightFeet === null || dimFeet === null) return null;
      return {
        type,
        ...base,
        senderName,
        combatantId,
        brightFeet: Math.max(0, Math.min(300, brightFeet)),
        dimFeet: Math.max(0, Math.min(300, dimFeet)),
      };
    }
    case 'token_mount': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      const rawMountId = raw['mountId'];
      const mountId = rawMountId === undefined ? undefined : str(rawMountId, ID_MAX);
      const rawControl = raw['mountControl'];
      const mountControl =
        rawControl === undefined
          ? undefined
          : rawControl === 'controlled' || rawControl === 'independent'
            ? rawControl
            : null;
      if (senderName === null || combatantId === null || mountId === null || mountControl === null) return null;
      return {
        type,
        ...base,
        senderName,
        combatantId,
        ...(mountId !== undefined ? { mountId } : {}),
        ...(mountControl !== undefined ? { mountControl } : {}),
      };
    }
    case 'target_attack': {
      const attackerName = str(raw['attackerName'], NAME_MAX);
      const targetIds = strList(raw['targetIds'], 100, ID_MAX);
      const customBonus = optNum(raw['customBonus']);
      const attackerAbilityMod = optNum(raw['attackerAbilityMod']);
      const mastery = raw['weaponMastery'];
      if (senderName === null || attackerName === null || !targetIds || !isActivityShape(raw['activity'])) return null;
      if (customBonus === null || attackerAbilityMod === null) return null;
      if (mastery !== undefined && typeof mastery !== 'string') return null;
      // Optional roll details from the player's sheet. A value the host cannot use is left out: the attack itself must never vanish.
      const mode = isMode(raw['rollModeOverride']) ? raw['rollModeOverride'] : undefined;
      const bonusExpr = cleanAttackBonus(raw['extraAttackBonusExpr']);
      const rawCrit = raw['critThreshold'];
      const crit = typeof rawCrit === 'number' && Number.isInteger(rawCrit) && rawCrit >= 18 && rawCrit <= 20 ? rawCrit : undefined;
      const modeCauses = cleanModeCauses(raw['modeCauses']);
      return {
        type,
        ...base,
        senderName,
        attackerName,
        targetIds,
        activity: withCleanHitSave(raw['activity']) as never,
        ...(customBonus !== undefined ? { customBonus } : {}),
        ...(mastery !== undefined ? { weaponMastery: mastery as never } : {}),
        ...(attackerAbilityMod !== undefined ? { attackerAbilityMod } : {}),
        ...(mode !== undefined ? { rollModeOverride: mode } : {}),
        ...(bonusExpr !== undefined ? { extraAttackBonusExpr: bonusExpr } : {}),
        ...(crit !== undefined ? { critThreshold: crit } : {}),
        ...(modeCauses ? { modeCauses } : {}),
      };
    }
    case 'target_save': {
      const attackerName = str(raw['attackerName'], NAME_MAX);
      const targetIds = strList(raw['targetIds'], 100, ID_MAX);
      const explicitDc = optNum(raw['explicitDc']);
      if (senderName === null || attackerName === null || !targetIds || !isActivityShape(raw['activity']) || explicitDc === null) return null;
      return { type, ...base, senderName, attackerName, targetIds, activity: withCleanHitSave(raw['activity']) as never, ...(explicitDc !== undefined ? { explicitDc } : {}) };
    }
    case 'target_auto': {
      const attackerName = str(raw['attackerName'], NAME_MAX);
      const targetIds = strList(raw['targetIds'], 100, ID_MAX);
      const activity = raw['activity'];
      if (senderName === null || attackerName === null || !targetIds || !isActivityShape(activity)) return null;
      // the host rolls this formula: a short string only with bounded dice count
      const formula = (activity as { damageFormula?: unknown }).damageFormula;
      if (typeof formula !== 'string' || formula.length > 60) return null;
      for (const m of formula.matchAll(/(\d+)d\d+/gi)) {
        if (Number(m[1]) > 100) return null;
      }
      return { type, ...base, senderName, attackerName, targetIds, activity: activity as never };
    }
    case 'content_fix_proposed': {
      const fix = raw['fix'];
      if (senderName === null || !isObj(fix)) return null;
      const fixId = str(fix['id'], ID_MAX);
      const entityId = str(fix['entityId'], ID_MAX);
      if (fixId === null || entityId === null) return null;
      return { type, ...base, senderName, fix: fix as never };
    }
    case 'campaign_packs': {
      const campaignId = str(raw['campaignId'], ID_MAX);
      const packs = cleanPacks(raw['packs']);
      if (senderName === null || campaignId === null || !packs) return null;
      return { type, ...base, senderName, campaignId, packs };
    }
    case 'claim_token': {
      const combatantId = str(raw['combatantId'], ID_MAX);
      if (senderName === null || combatantId === null) return null;
      return { type, ...base, senderName, combatantId };
    }
    case 'party_stash_sync': {
      const partyLootGp = num(raw['partyLootGp']);
      if (senderName === null || partyLootGp === null || partyLootGp < 0 || partyLootGp > 1e9 || !isStashShape(raw['partyStash'])) return null;
      const ops = raw['ops'] === undefined ? undefined : cleanStashOps(raw['ops']);
      if (ops === null) return null;
      const goldDelta = optNum(raw['goldDelta']);
      if (goldDelta === null || (goldDelta !== undefined && Math.abs(goldDelta) > 1e9)) return null;
      const hostAuthoritativeStash = typeof raw['hostAuthoritativeStash'] === 'boolean' ? raw['hostAuthoritativeStash'] : undefined;
      return { type, ...base, senderName, partyLootGp, partyStash: raw['partyStash'] as never, ...(ops ? { ops } : {}), ...(goldDelta !== undefined ? { goldDelta } : {}), ...(hostAuthoritativeStash !== undefined ? { hostAuthoritativeStash } : {}) };
    }
    case 'party_stash_request': {
      const partyLootGp = num(raw['partyLootGp']);
      if (senderName === null || partyLootGp === null || partyLootGp < 0 || partyLootGp > 1e9) return null;
      const ops = cleanStashOps(raw['ops']);
      if (!ops) return null;
      const goldDelta = optNum(raw['goldDelta']);
      if (goldDelta === null || (goldDelta !== undefined && Math.abs(goldDelta) > 1e9)) return null;
      return { type, ...base, senderName, partyLootGp, ops, ...(goldDelta !== undefined ? { goldDelta } : {}) };
    }
    case 'target_heal': {
      const targetIds = strList(raw['targetIds'], 100, ID_MAX);
      const amount = num(raw['amount']);
      const sourceName = str(raw['sourceName'], 200);
      if (senderName === null || !targetIds || amount === null || amount <= 0 || amount > 10000 || sourceName === null) return null;
      return { type, ...base, senderName, targetIds, amount, sourceName };
    }
    case 'target_buff': {
      const targetIds = strList(raw['targetIds'], 100, ID_MAX);
      const effectName = str(raw['effectName'], 200);
      const sourceCombatantId = str(raw['sourceCombatantId'], ID_MAX);
      const durationRounds = optNum(raw['durationRounds']);
      if (senderName === null || !targetIds || effectName === null || sourceCombatantId === null || typeof raw['isConcentration'] !== 'boolean' || durationRounds === null) return null;
      return { type, ...base, senderName, targetIds, effectName, sourceCombatantId, isConcentration: raw['isConcentration'], ...(durationRounds !== undefined ? { durationRounds } : {}) };
    }
    case 'snapshot': {
      const campaignId = str(raw['campaignId'], ID_MAX);
      const packs = cleanPacks(raw['packs']);
      const partyLootGp = num(raw['partyLootGp']);
      const handoutRaw = raw['handout'];
      const handout = handoutRaw === null || handoutRaw === undefined ? null : cleanHandout(handoutRaw);
      const shopRaw = raw['shop'];
      const shop = shopRaw === undefined ? undefined : shopRaw === null ? null : cleanSharedShop(shopRaw);
      const yourClaim = raw['yourClaim'] === null || raw['yourClaim'] === undefined ? null : str(raw['yourClaim'], ID_MAX);
      if (senderName === null || campaignId === null || !packs || partyLootGp === null) return null;
      if (!isEncounterShape(raw['encounter']) || !isStashShape(raw['partyStash'])) return null;
      if ((handoutRaw !== null && handoutRaw !== undefined && !handout) || (shopRaw !== undefined && shopRaw !== null && !shop) || (raw['yourClaim'] != null && yourClaim === null)) return null;
      return {
        type,
        ...base,
        senderName,
        encounter: cleanReceivedEncounter(raw['encounter']),
        campaignId,
        packs,
        partyLootGp,
        partyStash: raw['partyStash'] as never,
        handout,
        ...(shop !== undefined ? { shop } : {}),
        yourClaim,
        ...(typeof raw['hostAuthoritativeStash'] === 'boolean' ? { hostAuthoritativeStash: raw['hostAuthoritativeStash'] } : {}),
      };
    }
    case 'kick':
    case 'leave':
      return { type, ...base };
    case 'resync_request':
      if (senderName === null) return null;
      return { type, ...base, senderName };
    case 'heartbeat': {
      const seq = num(raw['seq']);
      const sentAt = num(raw['sentAt']);
      if (seq === null || sentAt === null) return null;
      return { type, ...base, seq, sentAt, ...(raw['reply'] === true ? { reply: true } : {}) };
    }
    case 'rtc_restart': {
      const kind = raw['kind'];
      const sdp = str(raw['sdp'], 200_000);
      if ((kind !== 'offer' && kind !== 'answer') || sdp === null) return null;
      return { type, ...base, kind, sdp };
    }
    case 'chunk': {
      const id = str(raw['chunkId'], ID_MAX);
      const index = num(raw['index']);
      const total = num(raw['total']);
      const data = str(raw['data'], CHUNK_SLICE * 4);
      if (id === null || index === null || total === null || data === null) return null;
      if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || total > MAX_CHUNKS || index < 0 || index >= total) return null;
      return { type, ...base, chunkId: id, index, total, data };
    }
    default:
      return null;
  }
}

/** Splits a serialized message into serialized `chunk` messages when it is too big for one send. */
export function chunkSerialized(serialized: string, senderId: string, chunkId: string): string[] {
  if (serialized.length <= CHUNK_THRESHOLD) return [serialized];
  const total = Math.ceil(serialized.length / CHUNK_SLICE);
  const out: string[] = [];
  for (let i = 0; i < total; i++) {
    out.push(JSON.stringify({ type: 'chunk', senderId, chunkId, index: i, total, data: serialized.slice(i * CHUNK_SLICE, (i + 1) * CHUNK_SLICE) }));
  }
  return out;
}

interface PartialMsg {
  total: number;
  parts: Map<number, string>;
  chars: number;
  startedAt: number;
}

/** Collects chunks per link. Time is checked lazily on every call (no timers). */
export class ChunkReassembler {
  private partials = new Map<string, PartialMsg>();

  constructor(private now: () => number = Date.now) {}

  /** Returns the full serialized message once the last chunk arrives, otherwise null. */
  accept(chunk: { senderId: string; chunkId: string; index: number; total: number; data: string }): string | null {
    this.sweep();
    const key = `${chunk.senderId}/${chunk.chunkId}`;
    let p = this.partials.get(key);
    if (!p) {
      if (this.partials.size >= MAX_PARTIALS) return null;
      p = { total: chunk.total, parts: new Map(), chars: 0, startedAt: this.now() };
      this.partials.set(key, p);
    }
    if (p.total !== chunk.total) {
      this.partials.delete(key);
      return null;
    }
    const existing = p.parts.get(chunk.index);
    if (existing !== undefined) {
      if (existing !== chunk.data) this.partials.delete(key);
      return null;
    }
    p.chars += chunk.data.length;
    if (p.chars > MAX_MESSAGE_CHARS) {
      this.partials.delete(key);
      return null;
    }
    p.parts.set(chunk.index, chunk.data);
    if (p.parts.size < p.total) return null;
    this.partials.delete(key);
    let full = '';
    for (let i = 0; i < p.total; i++) full += p.parts.get(i) ?? '';
    return full;
  }

  /** Drops incomplete messages older than the TTL. */
  sweep(): void {
    const t = this.now();
    for (const [key, p] of this.partials) {
      if (t - p.startedAt > CHUNK_TTL_MS) this.partials.delete(key);
    }
  }

  get pending(): number {
    return this.partials.size;
  }
}

/** Message types only the host may originate. The host drops them when a player sends one, and never forwards them. */
export const HOST_ONLY_TYPES: ReadonlySet<string> = new Set([
  'conc_check',
  'conc_settled',
  'death_hit',
  'encounter_state',
  'campaign_packs',
  'handout_show',
  'handout_hide',
  'shop_show',
  'shop_hide',
  'roll_request',
  'initiative_alert',
  'door_toggle',
  'session_marker',
  'card_dealt',
  'ai_control',
  'ai_decision',
  'seat_notice',
  'snapshot',
  'kick',
]);

/**
 * Player messages the host forwards to the other players, so everyone at the table sees them.
 * `whisper` is deliberately in neither set: it is private, so the host never relays it.
 */
export const RELAY_TYPES: ReadonlySet<string> = new Set(['roll', 'chat', 'ping', 'token_move', 'character_share', 'party_stash_sync']);

/** Remembers recent message ids so a message that arrives twice (e.g. relayed and direct) is handled once. */
export class SeenIds {
  private ids = new Set<string>();
  constructor(private cap = 500) {}
  /** Returns true if the id was already seen; records it otherwise. Messages without an id are never "seen". */
  seen(id: string | undefined): boolean {
    if (!id) return false;
    if (this.ids.has(id)) return true;
    this.ids.add(id);
    if (this.ids.size > this.cap) {
      const oldest = this.ids.values().next().value;
      if (oldest !== undefined) this.ids.delete(oldest);
    }
    return false;
  }
  clear() {
    this.ids.clear();
  }
}
