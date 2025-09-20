import * as crypto from 'crypto';
import { NetworkMessage, Peer, Block, Transaction } from '../types';
import { sha256d, bufferToHex, hexToBuffer } from '../crypto/hash';

// Network magic bytes for different networks
export const NETWORK_MAGIC = {
  mainnet: 0xd9b4bef9,
  testnet: 0x0709110b,
  regtest: 0xdab5bffa,
};

// Protocol version
export const PROTOCOL_VERSION = 70015;

// Service flags
export const SERVICE_FLAGS = {
  NODE_NETWORK: 1 << 0,     // Full node
  NODE_GETUTXO: 1 << 1,     // UTXO lookup
  NODE_BLOOM: 1 << 2,       // Bloom filtering
  NODE_WITNESS: 1 << 3,     // Witness data
  NODE_NETWORK_LIMITED: 1 << 10, // Limited node
};

// Message commands
export const MESSAGE_COMMANDS = {
  VERSION: 'version',
  VERACK: 'verack',
  PING: 'ping',
  PONG: 'pong',
  GETADDR: 'getaddr',
  ADDR: 'addr',
  INV: 'inv',
  GETDATA: 'getdata',
  NOTFOUND: 'notfound',
  GETBLOCKS: 'getblocks',
  GETHEADERS: 'getheaders',
  BLOCK: 'block',
  HEADERS: 'headers',
  TX: 'tx',
  MEMPOOL: 'mempool',
  REJECT: 'reject',
  SENDHEADERS: 'sendheaders',
  FEEFILTER: 'feefilter',
} as const;

// Inventory types
export const INV_TYPES = {
  ERROR: 0,
  MSG_TX: 1,
  MSG_BLOCK: 2,
  MSG_FILTERED_BLOCK: 3,
  MSG_CMPCT_BLOCK: 4,
  MSG_WITNESS_TX: 0x40000001,
  MSG_WITNESS_BLOCK: 0x40000002,
} as const;

export interface VersionMessage {
  version: number;
  services: number;
  timestamp: number;
  addrRecv: {
    services: number;
    ip: string;
    port: number;
  };
  addrFrom: {
    services: number;
    ip: string;
    port: number;
  };
  nonce: bigint;
  userAgent: string;
  startHeight: number;
  relay: boolean;
}

export interface InvItem {
  type: number;
  hash: string;
}

export interface AddrItem {
  time: number;
  services: number;
  ip: string;
  port: number;
}

export class NetworkProtocol {
  private networkMagic: number;
  private version: number;
  private userAgent: string;

  constructor(network: 'mainnet' | 'testnet' | 'regtest' = 'mainnet') {
    this.networkMagic = NETWORK_MAGIC[network];
    this.version = PROTOCOL_VERSION;
    this.userAgent = '/MidCoin:1.0.0/';
  }

  /**
   * Create network message
   */
  createMessage(command: string, payload: Buffer): Buffer {
    const magic = Buffer.alloc(4);
    magic.writeUInt32BE(this.networkMagic, 0);

    const commandBuffer = Buffer.alloc(12);
    commandBuffer.write(command, 0, 'ascii');

    const length = Buffer.alloc(4);
    length.writeUInt32LE(payload.length, 0);

    const checksum = sha256d(payload).slice(0, 4);

    return Buffer.concat([magic, commandBuffer, length, checksum, payload]);
  }

  /**
   * Parse network message
   */
  parseMessage(data: Buffer): NetworkMessage | null {
    if (data.length < 24) return null; // Minimum header size

    const magic = data.readUInt32BE(0);
    if (magic !== this.networkMagic) return null;

    const command = data.slice(4, 16).toString('ascii').replace(/\0+$/, '');
    const length = data.readUInt32LE(16);
    const checksum = data.slice(20, 24);

    if (data.length < 24 + length) return null; // Not enough data

    const payload = data.slice(24, 24 + length);
    const expectedChecksum = sha256d(payload).slice(0, 4);

    if (!checksum.equals(expectedChecksum)) {
      throw new Error('Invalid message checksum');
    }

    return {
      command,
      payload,
      checksum: bufferToHex(checksum),
    };
  }

  /**
   * Create version message
   */
  createVersionMessage(
    localServices: number,
    remoteAddress: { ip: string; port: number },
    localAddress: { ip: string; port: number },
    nonce: bigint,
    startHeight: number
  ): Buffer {
    const buffers: Buffer[] = [];

    // Version
    const versionBuffer = Buffer.alloc(4);
    versionBuffer.writeInt32LE(this.version, 0);
    buffers.push(versionBuffer);

    // Services
    const servicesBuffer = Buffer.alloc(8);
    servicesBuffer.writeBigUInt64LE(BigInt(localServices), 0);
    buffers.push(servicesBuffer);

    // Timestamp
    const timestampBuffer = Buffer.alloc(8);
    timestampBuffer.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000)), 0);
    buffers.push(timestampBuffer);

    // Remote address
    buffers.push(this.encodeNetAddr(SERVICE_FLAGS.NODE_NETWORK, remoteAddress.ip, remoteAddress.port));

    // Local address
    buffers.push(this.encodeNetAddr(localServices, localAddress.ip, localAddress.port));

    // Nonce
    const nonceBuffer = Buffer.alloc(8);
    nonceBuffer.writeBigUInt64LE(nonce, 0);
    buffers.push(nonceBuffer);

    // User agent
    const userAgentBuffer = this.encodeVarStr(this.userAgent);
    buffers.push(userAgentBuffer);

    // Start height
    const startHeightBuffer = Buffer.alloc(4);
    startHeightBuffer.writeInt32LE(startHeight, 0);
    buffers.push(startHeightBuffer);

    // Relay flag
    buffers.push(Buffer.from([1])); // true

    return Buffer.concat(buffers);
  }

  /**
   * Parse version message
   */
  parseVersionMessage(payload: Buffer): VersionMessage {
    let offset = 0;

    const version = payload.readInt32LE(offset);
    offset += 4;

    const services = Number(payload.readBigUInt64LE(offset));
    offset += 8;

    const timestamp = Number(payload.readBigInt64LE(offset));
    offset += 8;

    const addrRecv = this.decodeNetAddr(payload, offset);
    offset += 26;

    const addrFrom = this.decodeNetAddr(payload, offset);
    offset += 26;

    const nonce = payload.readBigUInt64LE(offset);
    offset += 8;

    const { value: userAgent, length: userAgentLength } = this.decodeVarStr(payload, offset);
    offset += userAgentLength;

    const startHeight = payload.readInt32LE(offset);
    offset += 4;

    const relay = payload.length > offset ? payload[offset] === 1 : true;

    return {
      version,
      services,
      timestamp,
      addrRecv,
      addrFrom,
      nonce,
      userAgent,
      startHeight,
      relay,
    };
  }

  /**
   * Create ping message
   */
  createPingMessage(nonce: bigint): Buffer {
    const buffer = Buffer.alloc(8);
    buffer.writeBigUInt64LE(nonce, 0);
    return buffer;
  }

  /**
   * Create pong message
   */
  createPongMessage(nonce: bigint): Buffer {
    const buffer = Buffer.alloc(8);
    buffer.writeBigUInt64LE(nonce, 0);
    return buffer;
  }

  /**
   * Create inventory message
   */
  createInvMessage(items: InvItem[]): Buffer {
    const buffers: Buffer[] = [];

    // Count
    buffers.push(this.encodeVarInt(items.length));

    // Items
    for (const item of items) {
      const typeBuffer = Buffer.alloc(4);
      typeBuffer.writeUInt32LE(item.type, 0);
      buffers.push(typeBuffer);

      const hashBuffer = hexToBuffer(item.hash);
      buffers.push(hashBuffer);
    }

    return Buffer.concat(buffers);
  }

  /**
   * Parse inventory message
   */
  parseInvMessage(payload: Buffer): InvItem[] {
    let offset = 0;
    const { value: count, length: countLength } = this.decodeVarInt(payload, offset);
    offset += countLength;

    const items: InvItem[] = [];

    for (let i = 0; i < count; i++) {
      const type = payload.readUInt32LE(offset);
      offset += 4;

      const hash = bufferToHex(payload.slice(offset, offset + 32));
      offset += 32;

      items.push({ type, hash });
    }

    return items;
  }

  /**
   * Create getdata message
   */
  createGetDataMessage(items: InvItem[]): Buffer {
    return this.createInvMessage(items); // Same format as inv
  }

  /**
   * Create addr message
   */
  createAddrMessage(addresses: AddrItem[]): Buffer {
    const buffers: Buffer[] = [];

    // Count
    buffers.push(this.encodeVarInt(addresses.length));

    // Addresses
    for (const addr of addresses) {
      // Time
      const timeBuffer = Buffer.alloc(4);
      timeBuffer.writeUInt32LE(addr.time, 0);
      buffers.push(timeBuffer);

      // Network address
      buffers.push(this.encodeNetAddr(addr.services, addr.ip, addr.port));
    }

    return Buffer.concat(buffers);
  }

  /**
   * Parse addr message
   */
  parseAddrMessage(payload: Buffer): AddrItem[] {
    let offset = 0;
    const { value: count, length: countLength } = this.decodeVarInt(payload, offset);
    offset += countLength;

    const addresses: AddrItem[] = [];

    for (let i = 0; i < count; i++) {
      const time = payload.readUInt32LE(offset);
      offset += 4;

      const netAddr = this.decodeNetAddr(payload, offset);
      offset += 26;

      addresses.push({
        time,
        services: netAddr.services,
        ip: netAddr.ip,
        port: netAddr.port,
      });
    }

    return addresses;
  }

  /**
   * Encode network address
   */
  private encodeNetAddr(services: number, ip: string, port: number): Buffer {
    const buffers: Buffer[] = [];

    // Services
    const servicesBuffer = Buffer.alloc(8);
    servicesBuffer.writeBigUInt64LE(BigInt(services), 0);
    buffers.push(servicesBuffer);

    // IPv6 address (IPv4 mapped)
    const ipBuffer = Buffer.alloc(16);
    if (ip.includes(':')) {
      // IPv6
      const parts = ip.split(':');
      for (let i = 0; i < 8; i++) {
        const part = parseInt(parts[i] || '0', 16);
        ipBuffer.writeUInt16BE(part, i * 2);
      }
    } else {
      // IPv4 mapped to IPv6
      ipBuffer.fill(0);
      ipBuffer[10] = 0xff;
      ipBuffer[11] = 0xff;
      const ipParts = ip.split('.').map(part => parseInt(part, 10));
      ipBuffer[12] = ipParts[0];
      ipBuffer[13] = ipParts[1];
      ipBuffer[14] = ipParts[2];
      ipBuffer[15] = ipParts[3];
    }
    buffers.push(ipBuffer);

    // Port
    const portBuffer = Buffer.alloc(2);
    portBuffer.writeUInt16BE(port, 0);
    buffers.push(portBuffer);

    return Buffer.concat(buffers);
  }

  /**
   * Decode network address
   */
  private decodeNetAddr(buffer: Buffer, offset: number): { services: number; ip: string; port: number } {
    const services = Number(buffer.readBigUInt64LE(offset));
    
    const ipBuffer = buffer.slice(offset + 8, offset + 24);
    let ip: string;
    
    // Check if IPv4 mapped
    if (ipBuffer[10] === 0xff && ipBuffer[11] === 0xff) {
      ip = `${ipBuffer[12]}.${ipBuffer[13]}.${ipBuffer[14]}.${ipBuffer[15]}`;
    } else {
      // IPv6
      const parts: string[] = [];
      for (let i = 0; i < 16; i += 2) {
        parts.push(ipBuffer.readUInt16BE(i).toString(16));
      }
      ip = parts.join(':');
    }
    
    const port = buffer.readUInt16BE(offset + 24);
    
    return { services, ip, port };
  }

  /**
   * Encode variable length integer
   */
  private encodeVarInt(value: number): Buffer {
    if (value < 0xfd) {
      return Buffer.from([value]);
    } else if (value <= 0xffff) {
      const buffer = Buffer.alloc(3);
      buffer[0] = 0xfd;
      buffer.writeUInt16LE(value, 1);
      return buffer;
    } else if (value <= 0xffffffff) {
      const buffer = Buffer.alloc(5);
      buffer[0] = 0xfe;
      buffer.writeUInt32LE(value, 1);
      return buffer;
    } else {
      const buffer = Buffer.alloc(9);
      buffer[0] = 0xff;
      buffer.writeBigUInt64LE(BigInt(value), 1);
      return buffer;
    }
  }

  /**
   * Decode variable length integer
   */
  private decodeVarInt(buffer: Buffer, offset: number): { value: number; length: number } {
    const firstByte = buffer[offset];
    
    if (firstByte < 0xfd) {
      return { value: firstByte, length: 1 };
    } else if (firstByte === 0xfd) {
      return { value: buffer.readUInt16LE(offset + 1), length: 3 };
    } else if (firstByte === 0xfe) {
      return { value: buffer.readUInt32LE(offset + 1), length: 5 };
    } else {
      return { value: Number(buffer.readBigUInt64LE(offset + 1)), length: 9 };
    }
  }

  /**
   * Encode variable length string
   */
  private encodeVarStr(str: string): Buffer {
    const strBuffer = Buffer.from(str, 'utf8');
    const lengthBuffer = this.encodeVarInt(strBuffer.length);
    return Buffer.concat([lengthBuffer, strBuffer]);
  }

  /**
   * Decode variable length string
   */
  private decodeVarStr(buffer: Buffer, offset: number): { value: string; length: number } {
    const { value: strLength, length: lengthSize } = this.decodeVarInt(buffer, offset);
    const str = buffer.slice(offset + lengthSize, offset + lengthSize + strLength).toString('utf8');
    return { value: str, length: lengthSize + strLength };
  }

  /**
   * Generate random nonce
   */
  generateNonce(): bigint {
    const buffer = crypto.randomBytes(8);
    return buffer.readBigUInt64LE(0);
  }
}
