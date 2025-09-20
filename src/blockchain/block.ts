import { Block, BlockHeader, Transaction, ChainState } from '../types';
import { sha256d, calculateMerkleRoot, bufferToHex, hexToBuffer, reverseBuffer } from '../crypto/hash';
import { calculateTransactionId, verifyTransaction, isCoinbaseTransaction } from '../transaction/transaction';

// Block size limits
export const MAX_BLOCK_SIZE = 1000000; // 1MB
export const MAX_BLOCK_WEIGHT = 4000000; // 4M weight units

// Block header size
export const BLOCK_HEADER_SIZE = 80;

// Genesis block constants
export const GENESIS_BLOCK_HASH = '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f';
export const GENESIS_TIMESTAMP = 1231006505; // January 3, 2009
export const GENESIS_BITS = 0x1d00ffff;
export const GENESIS_NONCE = 2083236893;

// Target timespan and spacing
export const TARGET_TIMESPAN = 14 * 24 * 60 * 60; // 2 weeks in seconds
export const TARGET_SPACING = 10 * 60; // 10 minutes in seconds
export const DIFFICULTY_ADJUSTMENT_INTERVAL = TARGET_TIMESPAN / TARGET_SPACING; // 2016 blocks

/**
 * Serialize block header
 */
export function serializeBlockHeader(header: BlockHeader): Buffer {
  const buffers: Buffer[] = [];

  // Version (4 bytes)
  const versionBuffer = Buffer.alloc(4);
  versionBuffer.writeUInt32LE(header.version, 0);
  buffers.push(versionBuffer);

  // Previous block hash (32 bytes, reversed)
  const prevHashBuffer = reverseBuffer(hexToBuffer(header.previousBlockHash));
  buffers.push(prevHashBuffer);

  // Merkle root (32 bytes, reversed)
  const merkleRootBuffer = reverseBuffer(hexToBuffer(header.merkleRoot));
  buffers.push(merkleRootBuffer);

  // Timestamp (4 bytes)
  const timestampBuffer = Buffer.alloc(4);
  timestampBuffer.writeUInt32LE(header.timestamp, 0);
  buffers.push(timestampBuffer);

  // Bits (4 bytes)
  const bitsBuffer = Buffer.alloc(4);
  bitsBuffer.writeUInt32LE(header.bits, 0);
  buffers.push(bitsBuffer);

  // Nonce (4 bytes)
  const nonceBuffer = Buffer.alloc(4);
  nonceBuffer.writeUInt32LE(header.nonce, 0);
  buffers.push(nonceBuffer);

  return Buffer.concat(buffers);
}

/**
 * Calculate block hash
 */
export function calculateBlockHash(header: BlockHeader): string {
  const serialized = serializeBlockHeader(header);
  const hash = sha256d(serialized);
  return bufferToHex(reverseBuffer(hash));
}

/**
 * Convert difficulty bits to target
 */
export function bitsToTarget(bits: number): bigint {
  const exponent = bits >> 24;
  const mantissa = bits & 0x00ffffff;
  
  if (exponent <= 3) {
    return BigInt(mantissa) >> BigInt(8 * (3 - exponent));
  } else {
    return BigInt(mantissa) << BigInt(8 * (exponent - 3));
  }
}

/**
 * Convert target to difficulty bits
 */
export function targetToBits(target: bigint): number {
  if (target === 0n) return 0;

  let exponent = 0;
  let mantissa = target;

  // Find the most significant byte
  while (mantissa > 0xffffffn) {
    mantissa >>= 8n;
    exponent++;
  }

  // Ensure mantissa fits in 3 bytes
  if (mantissa > 0x7fffffn) {
    mantissa >>= 8n;
    exponent++;
  }

  exponent += 3;

  return (exponent << 24) | Number(mantissa);
}

/**
 * Check if block hash meets difficulty target
 */
export function checkProofOfWork(hash: string, bits: number): boolean {
  const target = bitsToTarget(bits);
  const hashValue = BigInt('0x' + hash);
  return hashValue <= target;
}

/**
 * Calculate difficulty from bits
 */
export function calculateDifficulty(bits: number): number {
  const maxTarget = bitsToTarget(0x1d00ffff); // Genesis block difficulty
  const currentTarget = bitsToTarget(bits);
  return Number(maxTarget) / Number(currentTarget);
}

/**
 * Create genesis block
 */
export function createGenesisBlock(): Block {
  const coinbaseTx: Transaction = {
    version: 1,
    inputs: [{
      txid: '0'.repeat(64),
      vout: 0xffffffff,
      scriptSig: '04ffff001d0104455468652054696d65732030332f4a616e2f32303039204368616e63656c6c6f72206f6e206272696e6b206f66207365636f6e64206261696c6f757420666f722062616e6b73',
      sequence: 0xffffffff,
    }],
    outputs: [{
      value: 5000000000, // 50 BTC in satoshis
      scriptPubKey: '4104678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5fac',
    }],
    locktime: 0,
  };

  coinbaseTx.txid = calculateTransactionId(coinbaseTx);

  const header: BlockHeader = {
    version: 1,
    previousBlockHash: '0'.repeat(64),
    merkleRoot: calculateMerkleRoot([coinbaseTx.txid!]),
    timestamp: GENESIS_TIMESTAMP,
    bits: GENESIS_BITS,
    nonce: GENESIS_NONCE,
  };

  header.hash = calculateBlockHash(header);

  return {
    header,
    transactions: [coinbaseTx],
    height: 0,
  };
}

/**
 * Validate block structure
 */
export function validateBlockStructure(block: Block): { valid: boolean; error?: string } {
  // Check if block has transactions
  if (!block.transactions || block.transactions.length === 0) {
    return { valid: false, error: 'Block must contain at least one transaction' };
  }

  // Check if first transaction is coinbase
  if (!isCoinbaseTransaction(block.transactions[0])) {
    return { valid: false, error: 'First transaction must be coinbase' };
  }

  // Check that only first transaction is coinbase
  for (let i = 1; i < block.transactions.length; i++) {
    if (isCoinbaseTransaction(block.transactions[i])) {
      return { valid: false, error: 'Only first transaction can be coinbase' };
    }
  }

  // Verify merkle root
  const txHashes = block.transactions.map(tx => tx.txid!);
  const calculatedMerkleRoot = calculateMerkleRoot(txHashes);
  
  if (block.header.merkleRoot !== calculatedMerkleRoot) {
    return { valid: false, error: 'Invalid merkle root' };
  }

  // Verify block hash
  const calculatedHash = calculateBlockHash(block.header);
  if (block.header.hash && block.header.hash !== calculatedHash) {
    return { valid: false, error: 'Invalid block hash' };
  }

  // Check proof of work
  const hash = block.header.hash || calculatedHash;
  if (!checkProofOfWork(hash, block.header.bits)) {
    return { valid: false, error: 'Insufficient proof of work' };
  }

  // Check block size
  const blockSize = calculateBlockSize(block);
  if (blockSize > MAX_BLOCK_SIZE) {
    return { valid: false, error: 'Block size exceeds limit' };
  }

  return { valid: true };
}

/**
 * Validate block transactions
 */
export function validateBlockTransactions(block: Block): { valid: boolean; error?: string } {
  // Verify all transactions
  for (let i = 0; i < block.transactions.length; i++) {
    const tx = block.transactions[i];
    
    // Skip signature verification for coinbase transaction
    if (i === 0) continue;
    
    if (!verifyTransaction(tx)) {
      return { valid: false, error: `Invalid transaction at index ${i}` };
    }
  }

  return { valid: true };
}

/**
 * Calculate block size
 */
export function calculateBlockSize(block: Block): number {
  let size = BLOCK_HEADER_SIZE;
  
  // Add variable length integer for transaction count
  size += getVarIntSize(block.transactions.length);
  
  // Add transaction sizes
  for (const tx of block.transactions) {
    if (tx.size) {
      size += tx.size;
    } else {
      // Estimate transaction size
      size += estimateTransactionSize(tx);
    }
  }
  
  return size;
}

/**
 * Calculate block weight (for future SegWit compatibility)
 */
export function calculateBlockWeight(block: Block): number {
  // For now, weight = size * 4 (pre-SegWit)
  return calculateBlockSize(block) * 4;
}

/**
 * Estimate transaction size
 */
function estimateTransactionSize(tx: Transaction): number {
  let size = 4; // version
  size += getVarIntSize(tx.inputs.length);
  
  for (const input of tx.inputs) {
    size += 32; // txid
    size += 4;  // vout
    size += getVarIntSize(input.scriptSig.length / 2); // scriptSig length
    size += input.scriptSig.length / 2; // scriptSig
    size += 4;  // sequence
  }
  
  size += getVarIntSize(tx.outputs.length);
  
  for (const output of tx.outputs) {
    size += 8; // value
    size += getVarIntSize(output.scriptPubKey.length / 2); // scriptPubKey length
    size += output.scriptPubKey.length / 2; // scriptPubKey
  }
  
  size += 4; // locktime
  
  return size;
}

/**
 * Get variable length integer size
 */
function getVarIntSize(value: number): number {
  if (value < 0xfd) return 1;
  if (value <= 0xffff) return 3;
  if (value <= 0xffffffff) return 5;
  return 9;
}

/**
 * Get next difficulty target
 */
export function getNextDifficultyTarget(
  blocks: Block[], 
  currentHeight: number
): number {
  // If not at adjustment interval, return current target
  if ((currentHeight + 1) % DIFFICULTY_ADJUSTMENT_INTERVAL !== 0) {
    return blocks[blocks.length - 1].header.bits;
  }

  // Get first block of current period
  const firstBlockIndex = Math.max(0, blocks.length - DIFFICULTY_ADJUSTMENT_INTERVAL);
  const firstBlock = blocks[firstBlockIndex];
  const lastBlock = blocks[blocks.length - 1];

  // Calculate actual timespan
  const actualTimespan = lastBlock.header.timestamp - firstBlock.header.timestamp;
  
  // Limit adjustment (max 4x easier or 4x harder)
  const minTimespan = TARGET_TIMESPAN / 4;
  const maxTimespan = TARGET_TIMESPAN * 4;
  const clampedTimespan = Math.max(minTimespan, Math.min(maxTimespan, actualTimespan));

  // Calculate new target
  const currentTarget = bitsToTarget(lastBlock.header.bits);
  const newTarget = (currentTarget * BigInt(clampedTimespan)) / BigInt(TARGET_TIMESPAN);

  // Ensure target doesn't exceed maximum (genesis block target)
  const maxTarget = bitsToTarget(GENESIS_BITS);
  const finalTarget = newTarget > maxTarget ? maxTarget : newTarget;

  return targetToBits(finalTarget);
}

/**
 * Validate block against previous block
 */
export function validateBlockSequence(
  block: Block, 
  previousBlock: Block | null, 
  height: number
): { valid: boolean; error?: string } {
  
  if (height === 0) {
    // Genesis block validation
    if (block.header.previousBlockHash !== '0'.repeat(64)) {
      return { valid: false, error: 'Genesis block must have null previous hash' };
    }
    return { valid: true };
  }

  if (!previousBlock) {
    return { valid: false, error: 'Previous block required for non-genesis block' };
  }

  // Check previous block hash
  if (block.header.previousBlockHash !== previousBlock.header.hash) {
    return { valid: false, error: 'Invalid previous block hash' };
  }

  // Check timestamp (must be greater than previous block)
  if (block.header.timestamp <= previousBlock.header.timestamp) {
    return { valid: false, error: 'Block timestamp must be greater than previous block' };
  }

  // Check timestamp (not too far in the future - simplified)
  const now = Math.floor(Date.now() / 1000);
  if (block.header.timestamp > now + 2 * 60 * 60) { // 2 hours
    return { valid: false, error: 'Block timestamp too far in the future' };
  }

  return { valid: true };
}
