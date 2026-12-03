import fs from 'node:fs';
import { decodeCharacterShareCode, isValidRawCharacter } from '../../../src/engine/live-sync';
import type { RawCharacterState } from '../../../src/types/character';

/** A character from a JSON file (a RawCharacterState) or a `DFC1:` share code. */
export function loadCharacter(source: string, baseDir = process.cwd()): RawCharacterState {
  const trimmed = source.trim();
  if (trimmed.startsWith('DFC1:') || trimmed.includes('#char=')) return decodeCharacterShareCode(trimmed);
  const file = fs.existsSync(trimmed) ? trimmed : `${baseDir}/${trimmed}`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Cannot read character file "${source}": ${(e as Error).message}`);
  }
  if (!isValidRawCharacter(parsed)) throw new Error(`"${source}" is not a Sidereroll character (needs id, name, classes, baseAbilities, hp).`);
  return parsed;
}
