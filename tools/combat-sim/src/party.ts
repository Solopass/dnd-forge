/** Synthetic heroes built by the app's own New Character code. */
import { buildCharacterFromPreset } from '../../../src/engine/classes';
import type { CompendiumEntity } from '../../../src/types/compendium';
import type { RawCharacterState } from '../../../src/types/character';
import type { PartySpec } from './scenarios';

export function buildParty(specs: readonly PartySpec[], library: CompendiumEntity[]): RawCharacterState[] {
  const count = new Map<string, number>();
  return specs.map((spec) => {
    const n = (count.get(spec.className) ?? 0) + 1;
    count.set(spec.className, n);
    const name = n > 1 ? `${spec.className} ${n}` : spec.className;
    const built = buildCharacterFromPreset(
      {
        id: `sim-${name.toLowerCase().replace(/\s+/g, '-')}`,
        name,
        className: spec.className,
        level: spec.level,
        speciesName: 'Human',
        backgroundName: 'Soldier',
        ruleset: '2014',
        extraEntityIds: spec.extra ?? [],
      },
      library
    );
    return spec.resists ? { ...built, defenses: { resistances: spec.resists, immunities: [], vulnerabilities: [] } } : built;
  });
}
