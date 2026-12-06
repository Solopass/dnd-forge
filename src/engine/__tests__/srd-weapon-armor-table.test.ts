import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { WEAPON_PROPERTIES, isWeaponProperty } from '../content-vocabulary';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { SRD_ARMOR_ROWS, SRD_SHIELD_AC_BONUS, srdArmorRow } from '../srd-armor-table';
import { SRD_WEAPON_ROWS, srdWeaponData, srdWeaponRow, srdWeaponValues } from '../srd-weapon-table';
import equipment14 from '../../custom-content/items/srd-2014-equipment.json';
import equipment24 from '../../custom-content/items/srd-2024-equipment.json';

const json14 = equipment14 as unknown as CompendiumEntity[];
const json24 = equipment24 as unknown as CompendiumEntity[];
const handMade = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
const handWeapons = handMade.filter((e) => e.category === 'weapon' && /^(srd-wpn-|srd24-)/.test(e.id));
const diceOf = (formula: string | undefined) => (formula ?? '').replace(/\s+/g, '').split('+@')[0];

describe('SRD weapon table', () => {
  it('rows are well formed', () => {
    for (const row of SRD_WEAPON_ROWS) {
      for (const p of row.properties) expect(isWeaponProperty(p), `${row.name}: ${p}`).toBe(true);
      expect(row.properties.includes('versatile'), row.name).toBe(row.versatile !== undefined);
      expect(row.properties.includes('ammunition') || row.properties.includes('thrown') ? !!row.range : true, row.name).toBe(true);
      if (row.only !== '2014') expect(row.mastery, row.name).toBeDefined();
    }
    expect(SRD_WEAPON_ROWS.length).toBe(new Set(SRD_WEAPON_ROWS.map((r) => r.name)).size);
  });

  it('matches the dice, type and data of the 2014 JSON weapons', () => {
    const weapons = json14.filter((e) => e.category === 'weapon');
    expect(weapons.length).toBe(37);
    for (const e of weapons) {
      const v = srdWeaponValues(e.name, '2014');
      expect(v, e.name).toBeDefined();
      if (v?.damage !== undefined) {
        const act = e.activities[0]!;
        expect([e.name, diceOf(act.damageFormula), act.damageType]).toEqual([e.name, v.damage, v.damageType]);
      }
      expect(e.weapon, e.name).toEqual(srdWeaponData(e.name, '2014'));
      expect(e.weaponMastery, e.name).toBeUndefined();
    }
  });

  it('every 2024 SRD weapon is a weapon with an attack, its mastery and weapon data', () => {
    const byId = new Map(json24.map((e) => [e.id, e]));
    let seen = 0;
    for (const row of SRD_WEAPON_ROWS.filter((r) => r.only !== '2014')) {
      const slug = row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const e = byId.get(`srd24-gear-${slug}`);
      expect(e, row.name).toBeDefined();
      if (!e) continue;
      seen++;
      expect(e.category, row.name).toBe('weapon');
      expect(e.weaponMastery, row.name).toBe(row.mastery);
      expect(e.weapon, row.name).toEqual(srdWeaponData(row.name, '2024'));
      const act = e.activities[0]!;
      expect([act.type, diceOf(act.damageFormula), act.damageType, e.weight !== undefined]).toEqual(['attack', row.damage, row.damageType, true]);
      expect(act.attackAbility).toBe(row.ranged || row.properties.includes('finesse') ? 'dex' : 'str');
    }
    expect(seen).toBe(38);
  });

  it('agrees with the damage and property text of the hand-made weapons', () => {
    expect(handWeapons.length).toBeGreaterThan(40);
    const names = WEAPON_PROPERTIES.map((p) => p.replace('two-handed', 'two-handed'));
    const word = new RegExp(`\\b(${names.join('|')})\\b`, 'gi');
    for (const e of handWeapons) {
      const row = srdWeaponRow(e.name, e.ruleset);
      const v = srdWeaponValues(e.name, e.ruleset);
      expect(row && v, e.name).toBeTruthy();
      if (!row || !v) continue;
      const act = e.activities[0]!;
      expect([e.name, diceOf(act.damageFormula), act.damageType]).toEqual([e.name, v.damage, v.damageType]);
      expect(e.weapon, e.name).toEqual(srdWeaponData(e.name, e.ruleset));
      const notes = (e.entries[0] ?? '').split(/Mastery/)[0] ?? '';
      for (const m of notes.matchAll(word)) {
        expect(v.properties, `${e.name} text says ${m[1]}`).toContain(m[1]!.toLowerCase());
      }
      const versatile = /Versatile \((\d+d\d+)\)/.exec(notes);
      if (versatile) expect(v.versatile, e.name).toBe(versatile[1]);
      const range = /\((\d+)\/(\d+)\)/.exec(notes);
      if (range) expect(v.range, e.name).toEqual({ normal: Number(range[1]), long: Number(range[2]) });
      if (e.weaponMastery) expect(e.weaponMastery, e.name).toBe(v.mastery);
    }
  });
});

describe('SRD armor table', () => {
  const armorOf = (rows: readonly CompendiumEntity[]) => rows.filter((e) => e.category === 'armor');

  it('matches the 2014 JSON, the 2024 JSON and the hand-made armor', () => {
    for (const set of [armorOf(json14), armorOf(json24), armorOf(handMade)]) {
      for (const e of set.filter((x) => /^srd(14|24)?-(arm|gear)-/.test(x.id))) {
        const row = srdArmorRow(e.name);
        expect(row, e.name).toBeDefined();
        expect(e.acFormula, e.name).toEqual({ base: row!.base, dexCap: row!.dexCap });
        expect(e.acFlatBonus, e.name).toBeUndefined();
      }
    }
    expect(armorOf(json14).length).toBe(SRD_ARMOR_ROWS.length);
    expect(armorOf(json24).filter((e) => e.id.startsWith('srd24-gear-')).length).toBe(SRD_ARMOR_ROWS.length);
  });

  it('light armor has no Dexterity cap, medium 2, heavy 0', () => {
    for (const row of SRD_ARMOR_ROWS) expect(row.dexCap, row.name).toBe(row.category === 'light' ? null : row.category === 'medium' ? 2 : 0);
  });

  it('every Shield is a shield: +2 AC, no body-armor formula', () => {
    const shields = [...json14, ...json24, ...handMade].filter((e) => /^srd(14|24)?-(arm|gear)-shield$/.test(e.id));
    expect(shields.map((e) => e.id).sort()).toEqual(['srd-arm-shield', 'srd14-arm-shield', 'srd24-gear-shield']);
    for (const e of shields) {
      expect([e.name, e.category, e.acFlatBonus, e.acFormula]).toEqual(['Shield', 'shield', SRD_SHIELD_AC_BONUS, undefined]);
    }
  });
});
