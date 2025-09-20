// Core type definitions for MidCoin

export interface PublicKey {
  x: string;
  y: string;
  compressed: boolean;
}

export interface PrivateKey {
  key: string;
  publicKey: PublicKey;
}

export interface Address {
  hash160: string;
  address: string;
  type: 'p2pkh' | 'p2sh';
}

export interface TransactionInput {
  txid: string;
  vout: number;
  scriptSig: string;
  sequence: number;
  prevOutput?: TransactionOutput;
}

export interface TransactionOutput {
  value: number; // satoshis
  scriptPubKey: string;
  address?: string;
}

export interface Transaction {
  version: number;
  inputs: TransactionInput[];
  outputs: TransactionOutput[];
  locktime: number;
  txid?: string;
  hash?: string;
  size?: number;
  vsize?: number;
  weight?: number;
}

export interface BlockHeader {
  version: number;
  previousBlockHash: string;
  merkleRoot: string;
  timestamp: number;
  bits: number;
  nonce: number;
  hash?: string;
}

export interface Block {
  header: BlockHeader;
  transactions: Transaction[];
  height?: number;
  size?: number;
  weight?: number;
}

export interface UTXO {
  txid: string;
  vout: number;
  value: number;
  scriptPubKey: string;
  address?: string;
  height?: number;
  coinbase?: boolean;
}

export interface Peer {
  id: string;
  host: string;
  port: number;
  version: number;
  services: number;
  lastSeen: number;
  connected: boolean;
}

export interface NetworkMessage {
  command: string;
  payload: Buffer;
  checksum: string;
}

export interface MiningCandidate {
  block: Block;
  target: string;
  difficulty: number;
}

export interface ChainState {
  height: number;
  bestBlockHash: string;
  totalWork: string;
  medianTime: number;
  difficulty: number;
}

export type NetworkType = 'mainnet' | 'testnet' | 'regtest';

export interface Config {
  network: NetworkType;
  dataDir: string;
  rpcPort: number;
  p2pPort: number;
  maxConnections: number;
  mining: boolean;
  miningAddress?: string;
}
