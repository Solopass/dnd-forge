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

    await expect(decryptArchive({ ...env, salt: '!!!not-base64!!!' }, 'correct-horse')).rejects.toThrow('corrupted');
    await expect(decryptArchive({ ...env, iv: btoa('short') }, 'correct-horse')).rejects.toThrow('unexpected salt or IV length');
  });
});
