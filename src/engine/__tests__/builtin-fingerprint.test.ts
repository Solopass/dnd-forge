import { describe, expect, it } from 'vitest';
import { builtinFingerprint } from '../builtin-fingerprint';

describe('builtinFingerprint', () => {
  it('is stable and ignores id order and duplicates', () => {
    expect(builtinFingerprint('v1', ['b', 'a', 'a'])).toBe(builtinFingerprint('v1', ['a', 'b']));
  });
  it('changes with the version, an added id or a renamed id', () => {
    const base = builtinFingerprint('v1', ['a', 'b']);
    expect(builtinFingerprint('v2', ['a', 'b'])).not.toBe(base);
    expect(builtinFingerprint('v1', ['a', 'b', 'c'])).not.toBe(base);
    expect(builtinFingerprint('v1', ['a', 'bb'])).not.toBe(base);
    expect(builtinFingerprint('v1', ['ab', 'c'])).not.toBe(builtinFingerprint('v1', ['a', 'bc']));
  });
});
