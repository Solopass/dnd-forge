import { describe, expect, it } from 'vitest';
import { generateQrMatrix } from '../qr-svg';

describe('qr-svg', () => {
  it('generates a valid Version 1 QR matrix (21x21) for short room codes', () => {
    const matrix = generateQrMatrix('SIDE-A7K2');
    expect(matrix).not.toBeNull();
    expect(matrix!.length).toBe(21);
    expect(matrix![0]?.length).toBe(21);
    // Top-left finder corner must be dark
    expect(matrix![0]?.[0]).toBe(true);
    expect(matrix![0]?.[6]).toBe(true);
    expect(matrix![3]?.[3]).toBe(true);
    // Dark module at (size - 8, 8)
    expect(matrix![13]?.[8]).toBe(true);
  });

  it('returns null for empty input or payloads exceeding Version 4-L capacity', () => {
    expect(generateQrMatrix('   ')).toBeNull();
    expect(generateQrMatrix('A'.repeat(100))).toBeNull();
  });
});
