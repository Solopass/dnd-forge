import { describe, expect, it } from 'vitest';
import { decryptArchive, encryptArchive, isEncryptedArchive } from '../encrypted-archive';

describe('encrypted-archive', () => {
  it('round-trips a campaign backup payload with PBKDF2 + AES-256-GCM', async () => {
    const sample = {
      app: 'dnd-forge',
      schemaVersion: 8,
      campaigns: [{ id: 'camp-1', name: 'Moonstone Vale' }],
      notes: ['Secret tower key'],
    };

    const env = await encryptArchive(sample, 'table-secret-42', { iterations: 10_000 });
    expect(isEncryptedArchive(env)).toBe(true);
    expect(env.ciphertext).not.toContain('Moonstone');

    const decoded = await decryptArchive<typeof sample>(env, 'table-secret-42');
    expect(decoded).toEqual(sample);
  });

  it('rejects short passphrases, wrong passphrases, and invalid envelopes', async () => {
    await expect(encryptArchive({ ok: true }, 'short')).rejects.toThrow('at least 8 characters');

    const env = await encryptArchive({ ok: true }, 'correct-horse', { iterations: 10_000 });
    await expect(decryptArchive(env, 'wrong-pass')).rejects.toThrow('Could not decrypt');
    await expect(decryptArchive({ not: 'an-archive' }, 'correct-horse')).rejects.toThrow('Invalid or unsupported');
    expect(isEncryptedArchive({ format: 'dnd-forge-encrypted-archive', version: 2 })).toBe(false);
    expect(isEncryptedArchive({ ...env, iterations: 99_999_999 })).toBe(false);

    expect(isEncryptedArchive({ ...env, salt: '!!!not-base64!!!' })).toBe(false);
    await expect(decryptArchive({ ...env, salt: '!!!not-base64!!!' }, 'correct-horse')).rejects.toThrow('Invalid or unsupported');
    await expect(decryptArchive({ ...env, iv: btoa('short') }, 'correct-horse')).rejects.toThrow('unexpected salt or IV length');
    await expect(decryptArchive({ ...env, ciphertext: btoa('short') }, 'correct-horse')).rejects.toThrow('corrupted');

    const tampered = env.ciphertext.slice(0, -2) + (env.ciphertext.endsWith('AA') ? 'BB' : 'AA');
    await expect(decryptArchive({ ...env, ciphertext: tampered }, 'correct-horse')).rejects.toThrow('Could not decrypt');
  });

  it('preserves leading and trailing whitespace in passphrases', async () => {
    const env = await encryptArchive({ secret: 1 }, '  spaced-pass  ', { iterations: 10_000 });
    await expect(decryptArchive(env, 'spaced-pass')).rejects.toThrow('Could not decrypt');
    expect(await decryptArchive(env, '  spaced-pass  ')).toEqual({ secret: 1 });
  });

  it('rejects non-integer or non-finite iterations safely', async () => {
    const env = await encryptArchive({ ok: true }, 'correct-horse', { iterations: 10_000 });
    expect(isEncryptedArchive({ ...env, iterations: 10_000.5 })).toBe(false);
    expect(isEncryptedArchive({ ...env, iterations: Number.NaN })).toBe(false);
    expect(isEncryptedArchive({ ...env, iterations: Number.POSITIVE_INFINITY })).toBe(false);

    const defaulted = await encryptArchive({ ok: true }, 'correct-horse', { iterations: Number.NaN });
    expect(defaulted.iterations).toBe(600_000);
  });
});
