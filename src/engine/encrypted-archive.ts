export interface EncryptedArchiveEnvelope {
  format: 'dnd-forge-encrypted-archive';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  cipher: 'AES-256-GCM';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const DEFAULT_ITERATIONS = 600_000;
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 2_000_000;
const MIN_PASSPHRASE_LENGTH = 8;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const CANONICAL_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isCanonicalBase64(b64: string): boolean {
  return b64.length > 0 && CANONICAL_BASE64.test(b64);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  if (!isCanonicalBase64(b64)) {
    throw new Error('Invalid base64 encoding.');
  }
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

/** Type guard for a versioned encrypted D&D Forge campaign archive envelope. */
export function isEncryptedArchive(raw: unknown): raw is EncryptedArchiveEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    obj.format === 'dnd-forge-encrypted-archive' &&
    obj.version === 1 &&
    obj.kdf === 'PBKDF2-SHA256' &&
    obj.cipher === 'AES-256-GCM' &&
    typeof obj.iterations === 'number' &&
    Number.isInteger(obj.iterations) &&
    obj.iterations >= MIN_ITERATIONS &&
    obj.iterations <= MAX_ITERATIONS &&
    typeof obj.salt === 'string' &&
    isCanonicalBase64(obj.salt) &&
    typeof obj.iv === 'string' &&
    isCanonicalBase64(obj.iv) &&
    typeof obj.ciphertext === 'string' &&
    isCanonicalBase64(obj.ciphertext)
  );
}

/**
 * Encrypts any JSON-serializable backup/campaign payload using Web Crypto (PBKDF2-SHA256 + AES-256-GCM).
 * Requires no external dependencies and runs fully offline in modern browsers.
 */
export async function encryptArchive<T>(
  payload: T,
  passphrase: string,
  opts?: { iterations?: number }
): Promise<EncryptedArchiveEnvelope> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const requested = opts?.iterations ?? DEFAULT_ITERATIONS;
  const safeRequested = Number.isFinite(requested) ? requested : DEFAULT_ITERATIONS;
  const iterations = Math.min(MAX_ITERATIONS, Math.max(MIN_ITERATIONS, Math.round(safeRequested)));
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(SALT_BYTES)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  const key = await deriveKey(passphrase, salt, iterations, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    format: 'dnd-forge-encrypted-archive',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    cipher: 'AES-256-GCM',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Decrypts and parses a versioned encrypted archive envelope.
 * Throws a descriptive error if the envelope is invalid, tampered with, or the passphrase is wrong.
 */
export async function decryptArchive<T>(raw: unknown, passphrase: string): Promise<T> {
  if (!isEncryptedArchive(raw)) {
    throw new Error('Invalid or unsupported encrypted archive format.');
  }
  if (passphrase.length === 0) {
    throw new Error('Passphrase is required to decrypt this archive.');
  }

  let salt: Uint8Array<ArrayBuffer>;
  let iv: Uint8Array<ArrayBuffer>;
  let ciphertext: Uint8Array<ArrayBuffer>;
  try {
    salt = fromBase64(raw.salt);
    iv = fromBase64(raw.iv);
    ciphertext = fromBase64(raw.ciphertext);
  } catch {
    throw new Error('Could not decrypt archive. The file appears corrupted.');
  }

  if (salt.byteLength !== SALT_BYTES || iv.byteLength !== IV_BYTES) {
    throw new Error('Invalid encrypted archive parameters (unexpected salt or IV length).');
  }
  if (ciphertext.byteLength < GCM_TAG_BYTES) {
    throw new Error('Could not decrypt archive. The file appears corrupted.');
  }

  let plaintext: ArrayBuffer;
  try {
    const key = await deriveKey(passphrase, salt, raw.iterations, ['decrypt']);
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Could not decrypt archive. Check your passphrase or file integrity.');
  }

  try {
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    throw new Error('Could not decrypt archive. Decrypted payload is not valid JSON.');
  }
}
