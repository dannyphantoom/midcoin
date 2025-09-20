import * as crypto from 'crypto';

/**
 * SHA256 hash function - fundamental to Bitcoin
 */
export function sha256(data: Buffer): Buffer {
  return crypto.createHash('sha256').update(data).digest();
}

/**
 * Double SHA256 hash - used for block and transaction hashing
 */
export function sha256d(data: Buffer): Buffer {
  return sha256(sha256(data));
}

/**
 * RIPEMD160 hash function - used in address generation
 */
export function ripemd160(data: Buffer): Buffer {
  return crypto.createHash('ripemd160').update(data).digest();
}

/**
 * Hash160 - SHA256 followed by RIPEMD160 (used for addresses)
 */
export function hash160(data: Buffer): Buffer {
  return ripemd160(sha256(data));
}

/**
 * Hash256 - Double SHA256 (used for blocks and transactions)
 */
export function hash256(data: Buffer): Buffer {
  return sha256d(data);
}

/**
 * HMAC-SHA256 for key derivation
 */
export function hmacSha256(key: Buffer, data: Buffer): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

/**
 * PBKDF2 for key stretching (used in BIP39)
 */
export function pbkdf2(password: Buffer, salt: Buffer, iterations: number, keyLength: number): Buffer {
  return crypto.pbkdf2Sync(password, salt, iterations, keyLength, 'sha512');
}

/**
 * Generate secure random bytes
 */
export function randomBytes(length: number): Buffer {
  return crypto.randomBytes(length);
}

/**
 * Convert hex string to buffer
 */
export function hexToBuffer(hex: string): Buffer {
  return Buffer.from(hex, 'hex');
}

/**
 * Convert buffer to hex string
 */
export function bufferToHex(buffer: Buffer): string {
  return buffer.toString('hex');
}

/**
 * Reverse byte order (little endian <-> big endian)
 */
export function reverseBuffer(buffer: Buffer): Buffer {
  const reversed = Buffer.alloc(buffer.length);
  for (let i = 0; i < buffer.length; i++) {
    reversed[i] = buffer[buffer.length - 1 - i];
  }
  return reversed;
}

/**
 * Calculate merkle root from transaction hashes
 */
export function calculateMerkleRoot(txHashes: string[]): string {
  if (txHashes.length === 0) {
    return '0'.repeat(64);
  }
  
  if (txHashes.length === 1) {
    return txHashes[0];
  }
  
  let hashes = txHashes.map(hash => hexToBuffer(hash));
  
  while (hashes.length > 1) {
    const newHashes: Buffer[] = [];
    
    for (let i = 0; i < hashes.length; i += 2) {
      const left = hashes[i];
      const right = i + 1 < hashes.length ? hashes[i + 1] : left; // Duplicate if odd
      const combined = Buffer.concat([left, right]);
      newHashes.push(sha256d(combined));
    }
    
    hashes = newHashes;
  }
  
  return bufferToHex(hashes[0]);
}
