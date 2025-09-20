import { sha256, sha256d, hash160, bufferToHex, hexToBuffer } from '../crypto/hash';
import { generatePrivateKey, derivePublicKey, sign, verify, ECCPoint } from '../crypto/secp256k1';
import { base58Encode, base58Decode, base58CheckEncode, base58CheckDecode } from '../crypto/base58';

describe('Cryptographic Functions', () => {
  describe('Hash Functions', () => {
    test('SHA256 produces correct hash', () => {
      const input = Buffer.from('hello world', 'utf8');
      const hash = sha256(input);
      const expected = 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9';
      expect(bufferToHex(hash)).toBe(expected);
    });

    test('Double SHA256 works correctly', () => {
      const input = Buffer.from('hello', 'utf8');
      const hash = sha256d(input);
      expect(hash).toHaveLength(32);
    });

    test('Hash160 produces 20-byte output', () => {
      const input = Buffer.from('test data', 'utf8');
      const hash = hash160(input);
      expect(hash).toHaveLength(20);
    });

    test('Hex conversion works correctly', () => {
      const original = Buffer.from([0x01, 0x02, 0x03, 0x04]);
      const hex = bufferToHex(original);
      const converted = hexToBuffer(hex);
      expect(converted).toEqual(original);
    });
  });

  describe('ECDSA', () => {
    test('Key generation produces valid keys', () => {
      const privateKey = generatePrivateKey();
      const publicKey = derivePublicKey(privateKey);
      
      expect(privateKey).toBeGreaterThan(0n);
      expect(publicKey).toBeInstanceOf(ECCPoint);
      expect(publicKey.isInfinity).toBe(false);
    });

    test('Sign and verify works correctly', () => {
      const privateKey = generatePrivateKey();
      const publicKey = derivePublicKey(privateKey);
      const message = Buffer.from('test message', 'utf8');
      const messageHash = sha256(message);
      
      const signature = sign(messageHash, privateKey);
      const isValid = verify(messageHash, signature, publicKey);
      
      expect(isValid).toBe(true);
    });

    test('Invalid signature fails verification', () => {
      const privateKey1 = generatePrivateKey();
      const privateKey2 = generatePrivateKey();
      const publicKey2 = derivePublicKey(privateKey2);
      const message = Buffer.from('test message', 'utf8');
      const messageHash = sha256(message);
      
      const signature = sign(messageHash, privateKey1);
      const isValid = verify(messageHash, signature, publicKey2);
      
      expect(isValid).toBe(false);
    });
  });

  describe('Base58', () => {
    test('Base58 encode/decode works correctly', () => {
      const data = Buffer.from('hello world', 'utf8');
      const encoded = base58Encode(data);
      const decoded = base58Decode(encoded);
      
      expect(decoded).toEqual(data);
    });

    test('Base58Check encode/decode works correctly', () => {
      const data = Buffer.from([0x00, 0x01, 0x02, 0x03]);
      const encoded = base58CheckEncode(data);
      const decoded = base58CheckDecode(encoded);
      
      expect(decoded).toEqual(data);
    });

    test('Base58Check detects corruption', () => {
      const data = Buffer.from([0x00, 0x01, 0x02, 0x03]);
      const encoded = base58CheckEncode(data);
      const corrupted = encoded.slice(0, -1) + '1'; // Change last character
      
      expect(() => base58CheckDecode(corrupted)).toThrow();
    });
  });
});
