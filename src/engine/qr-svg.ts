/**
 * Minimal, zero-dependency QR Code generator (Byte mode, ECC Level L, Versions 1-4).
 * Supports payloads up to 78 UTF-8 bytes — plenty for 6-char room codes and short pairing URLs.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255] ?? 0;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function polyMul(p: number[], q: number[]): number[] {
  const res = new Array<number>(p.length + q.length - 1).fill(0);
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      res[i + j] = (res[i + j] ?? 0) ^ gfMul(p[i] ?? 0, q[j] ?? 0);
    }
  }
  return res;
}

function rsGenerator(degree: number): number[] {
  let g = [1];
  for (let i = 0; i < degree; i++) {
    g = polyMul(g, [1, GF_EXP[i] ?? 0]);
  }
  return g;
}

function rsEncode(data: Uint8Array, ecCount: number): number[] {
  const gen = rsGenerator(ecCount);
  const res = new Array<number>(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i] ?? 0;
  for (let i = 0; i < data.length; i++) {
    const coef = res[i] ?? 0;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] = (res[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, coef);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  align: number[];
}

// ECC Level L, single block for Versions 1-4
const VERSIONS: VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, align: [] },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, align: [6, 26] },
];

// Format info bits for ECC Level L (01) and masks 0..7 (already XOR'd with 101010000010010)
const FORMAT_BITS_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

function encodeByteMode(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, 8); // Char count (Versions 1-9 use 8 bits)
  for (const b of bytes) push(b, 8);
  const maxBits = spec.dataCodewords * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const data = new Uint8Array(spec.dataCodewords);
  const count = bits.length / 8;
  for (let i = 0; i < count; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | (bits[i * 8 + b] ?? 0);
    data[i] = byte;
  }
  const pads = [0xec, 0x11];
  for (let i = count, p = 0; i < spec.dataCodewords; i++, p = 1 - p) {
    data[i] = pads[p] ?? 0xec;
  }
  return data;
}

function makeMatrix(spec: VersionSpec): { modules: boolean[][]; reserved: boolean[][] } {
  const n = spec.size;
  const modules: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const reserved: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

  const set = (r: number, c: number, val: boolean, lock = true) => {
    const row = modules[r];
    const rrow = reserved[r];
    if (!row || !rrow || c < 0 || c >= n) return;
    row[c] = val;
    if (lock) rrow[c] = true;
  };

  const drawFinder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = tr + r;
        const cc = tc + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        set(rr, cc, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r]?.[c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          set(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Fixed dark module
  set(n - 8, 8, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      const r8 = reserved[8];
      const ri = reserved[i];
      if (r8) r8[i] = true;
      if (ri) ri[8] = true;
    }
  }
  for (let i = 0; i < 7; i++) {
    const r8 = reserved[8];
    const rb = reserved[n - 1 - i];
    if (r8) r8[n - 1 - i] = true;
    if (rb) rb[8] = true;
  }
  const r8 = reserved[8];
  if (r8) r8[n - 8] = true;

  return { modules, reserved };
}

function applyFormatBits(modules: boolean[][], mask: number): void {
  const n = modules.length;
  const bits = FORMAT_BITS_L[mask] ?? FORMAT_BITS_L[0] ?? 0;
  const bit = (i: number) => ((bits >> i) & 1) === 1;
  const set = (r: number, c: number, val: boolean) => {
    const row = modules[r];
    if (row && c >= 0 && c < n) row[c] = val;
  };

  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6));
  set(8, 8, bit(7));
  set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));

  for (let i = 0; i < 8; i++) set(8, n - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(n - 15 + i, 8, bit(i));
  set(n - 8, 8, true); // Fixed dark module per ISO/IEC 18004
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function scorePenalty(modules: boolean[][]): number {
  const n = modules.length;
  let score = 0;
  // Rule 1: 5+ consecutive same-color modules in row or column
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r]?.[c] === modules[r]?.[c - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r]?.[c] === modules[r - 1]?.[c]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  // Rule 2: 2x2 blocks of same-color modules
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r]?.[c];
      if (v === modules[r]?.[c + 1] && v === modules[r + 1]?.[c] && v === modules[r + 1]?.[c + 1]) {
        score += 3;
      }
    }
  }
  // Rule 3: finder-like patterns (1:1:3:1:1 dark/light/dark/light/dark with 4 light)
  const isPat = (arr: boolean[]): boolean =>
    arr.length === 11 &&
    ((Boolean(arr[0]) && !arr[1] && Boolean(arr[2]) && Boolean(arr[3]) && Boolean(arr[4]) && !arr[5] && Boolean(arr[6]) && !arr[7] && !arr[8]) && !arr[9] && !arr[10] ||
      (!arr[0] && !arr[1] && !arr[2] && !arr[3] && Boolean(arr[4]) && !arr[5] && Boolean(arr[6]) && Boolean(arr[7]) && Boolean(arr[8]) && !arr[9] && Boolean(arr[10])));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      const slice: boolean[] = [];
      for (let k = 0; k < 11; k++) slice.push(Boolean(modules[r]?.[c + k]));
      if (isPat(slice)) score += 40;
    }
  }
  for (let c = 0; c < n; c++) {
    for (let r = 0; r <= n - 11; r++) {
      const slice: boolean[] = [];
      for (let k = 0; k < 11; k++) slice.push(Boolean(modules[r + k]?.[c]));
      if (isPat(slice)) score += 40;
    }
  }
  // Rule 4: dark module ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (modules[r]?.[c]) dark++;
  }
  const pct = (dark * 100) / (n * n);
  const prev5 = Math.floor(pct / 5) * 5;
  const next5 = prev5 + 5;
  score += Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) * 2;
  return score;
}

/**
 * Generates a boolean QR code matrix (true = dark module) for `text`.
 * Returns null if `text` is empty or exceeds 78 UTF-8 bytes (Version 4-L capacity).
 */
export function generateQrMatrix(text: string): boolean[][] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const bytes = new TextEncoder().encode(trimmed);
  const spec = VERSIONS.find((v) => bytes.length + 2 <= v.dataCodewords);
  if (!spec) return null;

  const data = encodeByteMode(bytes, spec);
  const ec = rsEncode(data, spec.ecCodewords);
  const stream: number[] = [...Array.from(data), ...ec];

  const bits: number[] = [];
  for (const byte of stream) {
    for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  }

  const { modules: base, reserved } = makeMatrix(spec);
  const n = spec.size;

  // Zigzag placement
  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      const row = base[r];
      const rrow = reserved[r];
      if (!row || !rrow) continue;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!rrow[c]) {
          row[c] = bitIdx < bits.length ? bits[bitIdx++] === 1 : false;
        }
      }
    }
    upward = !upward;
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix: boolean[][] = [];
  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row, r) =>
      row.map((cell, c) => (reserved[r]?.[c] ? cell : cell !== maskBit(mask, r, c)))
    );
    applyFormatBits(candidate, mask);
    const s = scorePenalty(candidate);
    if (s < bestScore) {
      bestScore = s;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }
  applyFormatBits(bestMatrix, bestMask);
  return bestMatrix;
}
