import { expect } from 'vitest';
import type { CompendiumEntity } from '../../../types/compendium';
import { isFeatType, isRiderTarget, isWeaponProperty } from '../../content-vocabulary';

const FORMULA = /^[+-]?(?:\d*d\d+(?:k[hl]\d+)?|\d+|@\w+)(?:[+-](?:\d*d\d+(?:k[hl]\d+)?|\d+|@\w+))*$/;
const CATEGORIES = ['weapon', 'armor', 'shield', 'gear', 'spell', 'feature', 'feat', 'infusion', 'monster', 'background', 'species'];

/** What every entity that leaves the pipeline must satisfy, whatever went in. */
export function expectValidEntity(e: CompendiumEntity): void {
  expect(typeof e.id).toBe('string');
  expect(e.id.length).toBeGreaterThan(0);
  expect(typeof e.name).toBe('string');
  expect(e.name.length).toBeGreaterThan(0);
  expect(e.name.length).toBeLessThanOrEqual(200);
  expect(CATEGORIES).toContain(e.category);
  expect(['2014', '2024', 'homebrew']).toContain(e.ruleset);
  expect(typeof e.source).toBe('string');
  expect(Array.isArray(e.entries)).toBe(true);
  for (const line of e.entries) {
    expect(typeof line).toBe('string');
    expect(line.length).toBeLessThanOrEqual(20010);
  }
  expect(Array.isArray(e.activities)).toBe(true);
  if (e.category === 'spell') expect(Number.isInteger(e.spellLevel) && e.spellLevel! >= 0 && e.spellLevel! <= 9).toBe(true);
  if (e.category === 'monster') {
    expect(Number.isFinite(e.monsterMeta?.ac)).toBe(true);
    expect(Number.isFinite(e.monsterMeta?.hp)).toBe(true);
    expect(Number.isFinite(e.monsterMeta?.dexModifier)).toBe(true);
  }
  if (e.weapon) {
    expect(e.category).toBe('weapon');
    expect(['simple', 'martial']).toContain(e.weapon.kind);
    expect(typeof e.weapon.ranged).toBe('boolean');
    for (const p of e.weapon.properties) expect(isWeaponProperty(p)).toBe(true);
    if (e.weapon.range) expect(e.weapon.range.long).toBeGreaterThanOrEqual(e.weapon.range.normal);
    if (e.weapon.versatileDamage !== undefined) expect(e.weapon.versatileDamage).toMatch(/^\d+d\d+(?:[+-]\d+)?$/);
  }
  if (e.rider) {
    expect(['feature', 'feat', 'spell']).toContain(e.category);
    expect(['toggle', 'spend']).toContain(e.rider.mode);
    for (const t of e.rider.appliesTo) expect(isRiderTarget(t)).toBe(true);
    if (e.rider.mode === 'toggle') expect(Boolean(e.rider.attackBonus || e.rider.damageBonus)).toBe(true);
    if (e.rider.mode === 'spend') expect(e.rider.spend).toBeDefined();
    if (e.rider.spend === undefined) expect(e.rider.mode).toBe('toggle');
  }
  if (e.feat) {
    expect(e.category).toBe('feat');
    expect(isFeatType(e.feat.type)).toBe(true);
    for (const a of e.feat.prerequisite?.abilities?.anyOf ?? []) expect(a.min).toBeGreaterThanOrEqual(1);
    if (e.feat.prerequisite?.level !== undefined) expect(e.feat.prerequisite.level).toBeLessThanOrEqual(20);
  }
  if (e.monsterMeta?.cr !== undefined) expect(e.monsterMeta.cr).toMatch(/^(?:1\/8|1\/4|1\/2|\d+)$/);
  const ids = new Set<string>();
  for (const a of e.activities) {
    expect(typeof a.id).toBe('string');
    expect(ids.has(a.id)).toBe(false);
    ids.add(a.id);
    for (const k of ['attackBonusFormula', 'saveDcFormula', 'damageFormula', 'upcastDicePerLevel'] as const) {
      if (a[k] !== undefined) expect(a[k]).toMatch(FORMULA);
    }
  }
  // it must survive the database's structured clone and JSON
  expect(() => structuredClone(e)).not.toThrow();
  expect(() => JSON.stringify(e)).not.toThrow();
}
