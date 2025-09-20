import { sha256d } from './hash';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Encode data to Base58
 */
export function base58Encode(data: Buffer): string {
  if (data.length === 0) return '';

  // Convert to bigint for arithmetic
  let num = BigInt('0x' + data.toString('hex'));
  let result = '';

  // Count leading zeros
  let leadingZeros = 0;
  for (let i = 0; i < data.length && data[i] === 0; i++) {
    leadingZeros++;
  }

  // Convert to base58
  while (num > 0n) {
    const remainder = Number(num % 58n);
    result = BASE58_ALPHABET[remainder] + result;
    num = num / 58n;
  }

  // Add leading zeros as '1's
  result = '1'.repeat(leadingZeros) + result;

  return result;
}

/**
 * Decode Base58 string to buffer
 */
export function base58Decode(encoded: string): Buffer {
  if (encoded.length === 0) return Buffer.alloc(0);

  // Count leading '1's
  let leadingOnes = 0;
  for (let i = 0; i < encoded.length && encoded[i] === '1'; i++) {
    leadingOnes++;
  }

  // Convert from base58
  let num = 0n;
  for (let i = leadingOnes; i < encoded.length; i++) {
    const char = encoded[i];
    const index = BASE58_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid Base58 character: ${char}`);
    }
    num = num * 58n + BigInt(index);
  }

  // Convert to buffer
  const hex = num.toString(16);
  const paddedHex = hex.length % 2 === 0 ? hex : '0' + hex;
  const buffer = Buffer.from(paddedHex, 'hex');

  // Add leading zeros
  const leadingZeros = Buffer.alloc(leadingOnes);
  return Buffer.concat([leadingZeros, buffer]);
}

/**
 * Encode with checksum (Base58Check)
 */
export function base58CheckEncode(data: Buffer): string {
  const checksum = sha256d(data).slice(0, 4);
  const payload = Buffer.concat([data, checksum]);
  return base58Encode(payload);
}

/**
 * Decode and verify checksum (Base58Check)
 */
export function base58CheckDecode(encoded: string): Buffer {
  const decoded = base58Decode(encoded);
  
  if (decoded.length < 4) {
    throw new Error('Invalid Base58Check: too short');
  }

  const payload = decoded.slice(0, -4);
  const checksum = decoded.slice(-4);
  const expectedChecksum = sha256d(payload).slice(0, 4);

  if (!checksum.equals(expectedChecksum)) {
    throw new Error('Invalid Base58Check: checksum mismatch');
  }

  return payload;
}

/**
 * Check if string is valid Base58
 */
export function isValidBase58(str: string): boolean {
  try {
    base58Decode(str);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if string is valid Base58Check
 */
export function isValidBase58Check(str: string): boolean {
  try {
    base58CheckDecode(str);
    return true;
  } catch {
    return false;
  }
}
