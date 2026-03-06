import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // NIST SP 800-38D recommends 96-bit (12-byte) IVs for GCM
const TAG_LENGTH = 16;

function getEncryptionKey(): Buffer {
  const key = process.env.EIN_ENCRYPTION_KEY;
  if (!key || key.length !== 64) {
    throw new Error(
      'EIN_ENCRYPTION_KEY must be a 64-character hex string (256-bit key). ' +
      'Generate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
  }
  return Buffer.from(key, 'hex');
}

/**
 * Encrypt an EIN/Tax ID for storage.
 * Returns a base64-encoded string containing IV + ciphertext + auth tag.
 */
export function encryptEin(ein: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(ein, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  // Pack: IV (12) + encrypted + tag (16)
  const packed = Buffer.concat([iv, encrypted, tag]);
  return packed.toString('base64');
}

/**
 * Decrypt an EIN/Tax ID from storage.
 */
export function decryptEin(encryptedBase64: string): string {
  const key = getEncryptionKey();
  const packed = Buffer.from(encryptedBase64, 'base64');

  const iv = packed.subarray(0, IV_LENGTH);
  const tag = packed.subarray(packed.length - TAG_LENGTH);
  const encrypted = packed.subarray(IV_LENGTH, packed.length - TAG_LENGTH);

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

/**
 * Extract last 4 characters of an EIN for display purposes.
 * Input: "12-3456789" → "6789"
 */
export function einLast4(ein: string): string {
  const digits = ein.replace(/\D/g, '');
  return digits.slice(-4);
}
