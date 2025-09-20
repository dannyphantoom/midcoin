import { generatePrivateKey, derivePublicKey, ECCPoint } from '../crypto/secp256k1';
import { hash160, bufferToHex, hexToBuffer } from '../crypto/hash';
import { base58CheckEncode, base58CheckDecode } from '../crypto/base58';
import { PublicKey, PrivateKey, Address } from '../types';

// Network version bytes
export const NETWORK_VERSIONS = {
  mainnet: {
    pubkeyHash: 0x00,
    scriptHash: 0x05,
    privateKey: 0x80,
  },
  testnet: {
    pubkeyHash: 0x6f,
    scriptHash: 0xc4,
    privateKey: 0xef,
  },
};

/**
 * Generate a new private key
 */
export function generateNewPrivateKey(): PrivateKey {
  const privateKeyBigInt = generatePrivateKey();
  const publicKeyPoint = derivePublicKey(privateKeyBigInt);
  
  const privateKeyHex = privateKeyBigInt.toString(16).padStart(64, '0');
  
  const publicKey: PublicKey = {
    x: publicKeyPoint.x.toString(16).padStart(64, '0'),
    y: publicKeyPoint.y.toString(16).padStart(64, '0'),
    compressed: true,
  };

  return {
    key: privateKeyHex,
    publicKey,
  };
}

/**
 * Import private key from WIF (Wallet Import Format)
 */
export function importPrivateKeyFromWIF(wif: string): PrivateKey {
  const decoded = base58CheckDecode(wif);
  
  if (decoded.length !== 33 && decoded.length !== 34) {
    throw new Error('Invalid WIF length');
  }

  const versionByte = decoded[0];
  const compressed = decoded.length === 34 && decoded[33] === 0x01;
  
  if (versionByte !== NETWORK_VERSIONS.mainnet.privateKey && 
      versionByte !== NETWORK_VERSIONS.testnet.privateKey) {
    throw new Error('Invalid WIF version byte');
  }

  const privateKeyBuffer = decoded.slice(1, compressed ? 33 : 33);
  const privateKeyBigInt = BigInt('0x' + privateKeyBuffer.toString('hex'));
  const publicKeyPoint = derivePublicKey(privateKeyBigInt);

  const publicKey: PublicKey = {
    x: publicKeyPoint.x.toString(16).padStart(64, '0'),
    y: publicKeyPoint.y.toString(16).padStart(64, '0'),
    compressed,
  };

  return {
    key: privateKeyBigInt.toString(16).padStart(64, '0'),
    publicKey,
  };
}

/**
 * Export private key to WIF format
 */
export function exportPrivateKeyToWIF(privateKey: PrivateKey, network: 'mainnet' | 'testnet' = 'mainnet'): string {
  const versionByte = NETWORK_VERSIONS[network].privateKey;
  const keyBuffer = hexToBuffer(privateKey.key);
  
  let payload = Buffer.concat([Buffer.from([versionByte]), keyBuffer]);
  
  if (privateKey.publicKey.compressed) {
    payload = Buffer.concat([payload, Buffer.from([0x01])]);
  }

  return base58CheckEncode(payload);
}

/**
 * Get public key from private key
 */
export function getPublicKeyFromPrivate(privateKey: string): PublicKey {
  const privateKeyBigInt = BigInt('0x' + privateKey);
  const publicKeyPoint = derivePublicKey(privateKeyBigInt);

  return {
    x: publicKeyPoint.x.toString(16).padStart(64, '0'),
    y: publicKeyPoint.y.toString(16).padStart(64, '0'),
    compressed: true,
  };
}

/**
 * Serialize public key to buffer
 */
export function serializePublicKey(publicKey: PublicKey): Buffer {
  const xBuffer = hexToBuffer(publicKey.x);
  const yBuffer = hexToBuffer(publicKey.y);

  if (publicKey.compressed) {
    const prefix = BigInt('0x' + publicKey.y) % 2n === 0n ? 0x02 : 0x03;
    return Buffer.concat([Buffer.from([prefix]), xBuffer]);
  } else {
    return Buffer.concat([Buffer.from([0x04]), xBuffer, yBuffer]);
  }
}

/**
 * Parse public key from buffer
 */
export function parsePublicKey(buffer: Buffer): PublicKey {
  if (buffer.length === 33 && (buffer[0] === 0x02 || buffer[0] === 0x03)) {
    // Compressed format
    const point = ECCPoint.fromHex(buffer.toString('hex'));
    return {
      x: point.x.toString(16).padStart(64, '0'),
      y: point.y.toString(16).padStart(64, '0'),
      compressed: true,
    };
  } else if (buffer.length === 65 && buffer[0] === 0x04) {
    // Uncompressed format
    const x = buffer.slice(1, 33).toString('hex');
    const y = buffer.slice(33, 65).toString('hex');
    return {
      x,
      y,
      compressed: false,
    };
  } else {
    throw new Error('Invalid public key format');
  }
}

/**
 * Create P2PKH (Pay-to-Public-Key-Hash) address from public key
 */
export function createP2PKHAddress(publicKey: PublicKey, network: 'mainnet' | 'testnet' = 'mainnet'): Address {
  const pubKeyBuffer = serializePublicKey(publicKey);
  const hash160Buffer = hash160(pubKeyBuffer);
  
  const versionByte = NETWORK_VERSIONS[network].pubkeyHash;
  const payload = Buffer.concat([Buffer.from([versionByte]), hash160Buffer]);
  const address = base58CheckEncode(payload);

  return {
    hash160: bufferToHex(hash160Buffer),
    address,
    type: 'p2pkh',
  };
}

/**
 * Create P2SH (Pay-to-Script-Hash) address from script
 */
export function createP2SHAddress(script: Buffer, network: 'mainnet' | 'testnet' = 'mainnet'): Address {
  const hash160Buffer = hash160(script);
  
  const versionByte = NETWORK_VERSIONS[network].scriptHash;
  const payload = Buffer.concat([Buffer.from([versionByte]), hash160Buffer]);
  const address = base58CheckEncode(payload);

  return {
    hash160: bufferToHex(hash160Buffer),
    address,
    type: 'p2sh',
  };
}

/**
 * Validate Bitcoin address
 */
export function validateAddress(address: string): { valid: boolean; type?: 'p2pkh' | 'p2sh'; network?: 'mainnet' | 'testnet' } {
  try {
    const decoded = base58CheckDecode(address);
    
    if (decoded.length !== 21) {
      return { valid: false };
    }

    const versionByte = decoded[0];
    
    if (versionByte === NETWORK_VERSIONS.mainnet.pubkeyHash) {
      return { valid: true, type: 'p2pkh', network: 'mainnet' };
    } else if (versionByte === NETWORK_VERSIONS.mainnet.scriptHash) {
      return { valid: true, type: 'p2sh', network: 'mainnet' };
    } else if (versionByte === NETWORK_VERSIONS.testnet.pubkeyHash) {
      return { valid: true, type: 'p2pkh', network: 'testnet' };
    } else if (versionByte === NETWORK_VERSIONS.testnet.scriptHash) {
      return { valid: true, type: 'p2sh', network: 'testnet' };
    }

    return { valid: false };
  } catch {
    return { valid: false };
  }
}

/**
 * Get hash160 from address
 */
export function getHash160FromAddress(address: string): Buffer {
  const decoded = base58CheckDecode(address);
  
  if (decoded.length !== 21) {
    throw new Error('Invalid address length');
  }

  return decoded.slice(1);
}
