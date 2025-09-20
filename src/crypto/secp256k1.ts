import * as crypto from 'crypto';
import { randomBytes, sha256, bufferToHex, hexToBuffer } from './hash';

// secp256k1 curve parameters
export const CURVE_ORDER = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141');
export const FIELD_SIZE = BigInt('0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F');
export const GENERATOR_X = BigInt('0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798');
export const GENERATOR_Y = BigInt('0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8');

export interface Point {
  x: bigint;
  y: bigint;
  isInfinity?: boolean;
}

export class ECCPoint {
  public x: bigint;
  public y: bigint;
  public isInfinity: boolean;

  constructor(x: bigint, y: bigint, isInfinity = false) {
    this.x = x;
    this.y = y;
    this.isInfinity = isInfinity;
  }

  static infinity(): ECCPoint {
    return new ECCPoint(0n, 0n, true);
  }

  static generator(): ECCPoint {
    return new ECCPoint(GENERATOR_X, GENERATOR_Y);
  }

  static fromHex(hex: string): ECCPoint {
    const buffer = hexToBuffer(hex);
    
    if (buffer.length === 33 && (buffer[0] === 0x02 || buffer[0] === 0x03)) {
      // Compressed format
      const x = BigInt('0x' + buffer.slice(1).toString('hex'));
      const y = this.calculateY(x, buffer[0] === 0x03);
      return new ECCPoint(x, y);
    } else if (buffer.length === 65 && buffer[0] === 0x04) {
      // Uncompressed format
      const x = BigInt('0x' + buffer.slice(1, 33).toString('hex'));
      const y = BigInt('0x' + buffer.slice(33, 65).toString('hex'));
      return new ECCPoint(x, y);
    } else {
      throw new Error('Invalid public key format');
    }
  }

  static calculateY(x: bigint, isOdd: boolean): bigint {
    // y^2 = x^3 + 7 (mod p)
    const ySqr = (x * x * x + 7n) % FIELD_SIZE;
    let y = this.modPow(ySqr, (FIELD_SIZE + 1n) / 4n, FIELD_SIZE);
    
    if ((y % 2n === 1n) !== isOdd) {
      y = FIELD_SIZE - y;
    }
    
    return y;
  }

  static modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
    let result = 1n;
    base = base % modulus;
    
    while (exponent > 0n) {
      if (exponent % 2n === 1n) {
        result = (result * base) % modulus;
      }
      exponent = exponent / 2n;
      base = (base * base) % modulus;
    }
    
    return result;
  }

  add(other: ECCPoint): ECCPoint {
    if (this.isInfinity) return other;
    if (other.isInfinity) return this;

    if (this.x === other.x) {
      if (this.y === other.y) {
        return this.double();
      } else {
        return ECCPoint.infinity();
      }
    }

    const dx = (other.x - this.x + FIELD_SIZE) % FIELD_SIZE;
    const dy = (other.y - this.y + FIELD_SIZE) % FIELD_SIZE;
    const dxInv = this.modInverse(dx, FIELD_SIZE);
    const m = (dy * dxInv) % FIELD_SIZE;

    const x3 = (m * m - this.x - other.x + 2n * FIELD_SIZE) % FIELD_SIZE;
    const y3 = (m * (this.x - x3) - this.y + 2n * FIELD_SIZE) % FIELD_SIZE;

    return new ECCPoint(x3, y3);
  }

  double(): ECCPoint {
    if (this.isInfinity) return this;

    const m = (3n * this.x * this.x * this.modInverse(2n * this.y, FIELD_SIZE)) % FIELD_SIZE;
    const x3 = (m * m - 2n * this.x + 2n * FIELD_SIZE) % FIELD_SIZE;
    const y3 = (m * (this.x - x3) - this.y + 2n * FIELD_SIZE) % FIELD_SIZE;

    return new ECCPoint(x3, y3);
  }

  multiply(scalar: bigint): ECCPoint {
    if (scalar === 0n || this.isInfinity) {
      return ECCPoint.infinity();
    }

    let result = ECCPoint.infinity();
    let addend = this;
    let k = scalar % CURVE_ORDER;

    while (k > 0n) {
      if (k & 1n) {
        result = result.add(addend);
      }
      addend = addend.double();
      k >>= 1n;
    }

    return result;
  }

  private modInverse(a: bigint, m: bigint): bigint {
    if (a < 0n) a = (a % m + m) % m;
    
    const extgcd = (a: bigint, b: bigint): [bigint, bigint, bigint] => {
      if (a === 0n) return [b, 0n, 1n];
      const [gcd, x1, y1] = extgcd(b % a, a);
      const x = y1 - (b / a) * x1;
      const y = x1;
      return [gcd, x, y];
    };

    const [gcd, x, _] = extgcd(a % m, m);
    if (gcd !== 1n) throw new Error('Modular inverse does not exist');
    return (x % m + m) % m;
  }

  toCompressed(): string {
    if (this.isInfinity) throw new Error('Cannot compress infinity point');
    
    const xBuffer = Buffer.alloc(32);
    xBuffer.writeBigUInt64BE(this.x, 24);
    const prefix = this.y % 2n === 0n ? 0x02 : 0x03;
    
    return Buffer.concat([Buffer.from([prefix]), xBuffer]).toString('hex');
  }

  toUncompressed(): string {
    if (this.isInfinity) throw new Error('Cannot convert infinity point');
    
    const xBuffer = Buffer.alloc(32);
    const yBuffer = Buffer.alloc(32);
    
    // Convert bigint to buffer (big endian)
    const xHex = this.x.toString(16).padStart(64, '0');
    const yHex = this.y.toString(16).padStart(64, '0');
    
    return '04' + xHex + yHex;
  }

  equals(other: ECCPoint): boolean {
    if (this.isInfinity && other.isInfinity) return true;
    if (this.isInfinity || other.isInfinity) return false;
    return this.x === other.x && this.y === other.y;
  }
}

/**
 * Generate a new private key
 */
export function generatePrivateKey(): bigint {
  let privateKey: bigint;
  do {
    const bytes = randomBytes(32);
    privateKey = BigInt('0x' + bytes.toString('hex'));
  } while (privateKey >= CURVE_ORDER || privateKey === 0n);
  
  return privateKey;
}

/**
 * Derive public key from private key
 */
export function derivePublicKey(privateKey: bigint): ECCPoint {
  return ECCPoint.generator().multiply(privateKey);
}

/**
 * Sign a message hash using ECDSA
 */
export function sign(messageHash: Buffer, privateKey: bigint): { r: bigint; s: bigint } {
  const z = BigInt('0x' + messageHash.toString('hex'));
  
  let k: bigint;
  let r: bigint;
  let s: bigint;
  
  do {
    do {
      k = generatePrivateKey();
      const R = ECCPoint.generator().multiply(k);
      r = R.x % CURVE_ORDER;
    } while (r === 0n);
    
    const kInv = modInverse(k, CURVE_ORDER);
    s = (kInv * (z + r * privateKey)) % CURVE_ORDER;
    
    if (s > CURVE_ORDER / 2n) {
      s = CURVE_ORDER - s;
    }
  } while (s === 0n);
  
  return { r, s };
}

/**
 * Verify ECDSA signature
 */
export function verify(messageHash: Buffer, signature: { r: bigint; s: bigint }, publicKey: ECCPoint): boolean {
  const { r, s } = signature;
  
  if (r <= 0n || r >= CURVE_ORDER || s <= 0n || s >= CURVE_ORDER) {
    return false;
  }
  
  const z = BigInt('0x' + messageHash.toString('hex'));
  const sInv = modInverse(s, CURVE_ORDER);
  const u1 = (z * sInv) % CURVE_ORDER;
  const u2 = (r * sInv) % CURVE_ORDER;
  
  const point = ECCPoint.generator().multiply(u1).add(publicKey.multiply(u2));
  
  if (point.isInfinity) return false;
  
  return point.x % CURVE_ORDER === r;
}

function modInverse(a: bigint, m: bigint): bigint {
  if (a < 0n) a = (a % m + m) % m;
  
  const extgcd = (a: bigint, b: bigint): [bigint, bigint, bigint] => {
    if (a === 0n) return [b, 0n, 1n];
    const [gcd, x1, y1] = extgcd(b % a, a);
    const x = y1 - (b / a) * x1;
    const y = x1;
    return [gcd, x, y];
  };

  const [gcd, x, _] = extgcd(a % m, m);
  if (gcd !== 1n) throw new Error('Modular inverse does not exist');
  return (x % m + m) % m;
}
