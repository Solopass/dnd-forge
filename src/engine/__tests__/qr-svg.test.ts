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
    // Format info bits at (0, 8) and (8, size - 1) must match (bit 0 copy pair)
    expect(matrix![0]?.[8]).toBe(matrix![8]?.[20]);
    // Format info bits at (5, 8) and (8, size - 6) must match (bit 5 copy pair)
    expect(matrix![5]?.[8]).toBe(matrix![8]?.[15]);
    // Format info bits at (8, 5) and (size - 6, 8) must match (bit 9 copy pair)
    expect(matrix![8]?.[5]).toBe(matrix![15]?.[8]);
    // Format info bits at (8, 0) and (size - 1, 8) must match (bit 14 copy pair)
    expect(matrix![8]?.[0]).toBe(matrix![20]?.[8]);
  });

  it('returns null for empty input or payloads exceeding Version 4-L capacity', () => {
    expect(generateQrMatrix('   ')).toBeNull();
    expect(generateQrMatrix('A'.repeat(100))).toBeNull();
  });
});
