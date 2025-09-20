import { Block, BlockHeader, Transaction, MiningCandidate } from '../types';
import { 
  calculateBlockHash, 
  checkProofOfWork, 
  bitsToTarget,
  calculateMerkleRoot,
  serializeBlockHeader
} from '../blockchain/block';
import { createCoinbaseTransaction } from '../transaction/transaction';
import { Blockchain } from '../blockchain/blockchain';
import { randomBytes } from '../crypto/hash';

export interface MiningOptions {
  minerAddress: string;
  minerScriptPubKey: string;
  threads?: number;
  maxIterations?: number;
  logInterval?: number;
}

export interface MiningResult {
  found: boolean;
  block?: Block;
  hash?: string;
  nonce?: number;
  attempts: number;
  hashrate: number;
  duration: number;
}

export class Miner {
  private blockchain: Blockchain;
  private options: MiningOptions;
  private mining = false;
  private threads: number;

  constructor(blockchain: Blockchain, options: MiningOptions) {
    this.blockchain = blockchain;
    this.options = options;
    this.threads = options.threads || 1;
  }

  /**
   * Start mining
   */
  async startMining(): Promise<void> {
    if (this.mining) {
      throw new Error('Already mining');
    }

    this.mining = true;
    console.log('Starting mining...');

    while (this.mining) {
      try {
        const candidate = this.createMiningCandidate();
        const result = await this.mineBlock(candidate);

        if (result.found && result.block) {
          console.log(`Block found! Hash: ${result.hash}`);
          console.log(`Nonce: ${result.nonce}, Attempts: ${result.attempts}`);
          console.log(`Hashrate: ${result.hashrate.toFixed(2)} H/s`);

          // Add block to blockchain
          const addResult = this.blockchain.addBlock(result.block);
          if (addResult.success) {
            console.log(`Block added to chain at height ${this.blockchain.getHeight()}`);
          } else {
            console.error(`Failed to add block: ${addResult.error}`);
          }
        } else {
          console.log(`Mining attempt completed. Attempts: ${result.attempts}, Hashrate: ${result.hashrate.toFixed(2)} H/s`);
        }

        // Small delay before next mining attempt
        await new Promise(resolve => setTimeout(resolve, 100));

      } catch (error) {
        console.error('Mining error:', error);
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }

  /**
   * Stop mining
   */
  stopMining(): void {
    this.mining = false;
    console.log('Mining stopped');
  }

  /**
   * Check if currently mining
   */
  isMining(): boolean {
    return this.mining;
  }

  /**
   * Create mining candidate
   */
  createMiningCandidate(): MiningCandidate {
    const bestBlock = this.blockchain.getBestBlock();
    const height = this.blockchain.getHeight() + 1;
    const nextDifficulty = this.blockchain.getNextDifficulty();

    // Create coinbase transaction
    const blockReward = this.calculateBlockReward(height);
    const coinbaseTx = createCoinbaseTransaction(
      height,
      blockReward,
      this.options.minerAddress,
      this.options.minerScriptPubKey
    );

    // Get pending transactions (simplified - no mempool yet)
    const transactions = [coinbaseTx];

    // Create block header
    const header: BlockHeader = {
      version: 1,
      previousBlockHash: bestBlock ? bestBlock.header.hash! : '0'.repeat(64),
      merkleRoot: calculateMerkleRoot(transactions.map(tx => tx.txid!)),
      timestamp: Math.floor(Date.now() / 1000),
      bits: nextDifficulty,
      nonce: 0,
    };

    const block: Block = {
      header,
      transactions,
      height,
    };

    const target = bitsToTarget(nextDifficulty);

    return {
      block,
      target: target.toString(16),
      difficulty: Number(BigInt('0x1d00ffff') / target),
    };
  }

  /**
   * Mine a block
   */
  async mineBlock(candidate: MiningCandidate): Promise<MiningResult> {
    const startTime = Date.now();
    let attempts = 0;
    const maxIterations = this.options.maxIterations || 1000000;
    const logInterval = this.options.logInterval || 100000;

    const block = candidate.block;
    const targetValue = BigInt('0x' + candidate.target);

    // Start with random nonce
    let nonce = Math.floor(Math.random() * 0xffffffff);

    while (attempts < maxIterations && this.mining) {
      block.header.nonce = nonce;
      block.header.timestamp = Math.floor(Date.now() / 1000);

      const hash = calculateBlockHash(block.header);
      const hashValue = BigInt('0x' + hash);

      attempts++;

      if (hashValue <= targetValue) {
        // Found valid block!
        block.header.hash = hash;
        const duration = Date.now() - startTime;
        const hashrate = attempts / (duration / 1000);

        return {
          found: true,
          block,
          hash,
          nonce,
          attempts,
          hashrate,
          duration,
        };
      }

      // Log progress
      if (attempts % logInterval === 0) {
        const duration = Date.now() - startTime;
        const hashrate = attempts / (duration / 1000);
        console.log(`Mining... Attempts: ${attempts}, Hashrate: ${hashrate.toFixed(2)} H/s`);
      }

      nonce = (nonce + 1) % 0x100000000; // Wrap around at 32-bit limit
    }

    // Mining stopped or max iterations reached
    const duration = Date.now() - startTime;
    const hashrate = attempts / (duration / 1000);

    return {
      found: false,
      attempts,
      hashrate,
      duration,
    };
  }

  /**
   * Mine with multiple threads (simplified)
   */
  async mineBlockMultiThreaded(candidate: MiningCandidate): Promise<MiningResult> {
    const promises: Promise<MiningResult>[] = [];
    
    for (let i = 0; i < this.threads; i++) {
      const threadCandidate = JSON.parse(JSON.stringify(candidate)); // Deep copy
      
      // Give each thread a different starting nonce range
      const startNonce = Math.floor((0xffffffff / this.threads) * i);
      threadCandidate.block.header.nonce = startNonce;
      
      promises.push(this.mineBlockThread(threadCandidate, i));
    }

    // Wait for first thread to find solution
    const result = await Promise.race(promises);
    
    // Stop all other threads
    this.mining = false;
    
    return result;
  }

  /**
   * Mining thread worker
   */
  private async mineBlockThread(candidate: MiningCandidate, threadId: number): Promise<MiningResult> {
    const startTime = Date.now();
    let attempts = 0;
    const maxIterations = this.options.maxIterations || 1000000;

    const block = candidate.block;
    const targetValue = BigInt('0x' + candidate.target);
    
    let nonce = block.header.nonce;
    const nonceStep = this.threads;

    while (attempts < maxIterations && this.mining) {
      block.header.nonce = nonce;
      block.header.timestamp = Math.floor(Date.now() / 1000);

      const hash = calculateBlockHash(block.header);
      const hashValue = BigInt('0x' + hash);

      attempts++;

      if (hashValue <= targetValue) {
        // Found valid block!
        block.header.hash = hash;
        const duration = Date.now() - startTime;
        const hashrate = attempts / (duration / 1000);

        console.log(`Thread ${threadId} found block!`);

        return {
          found: true,
          block,
          hash,
          nonce,
          attempts,
          hashrate,
          duration,
        };
      }

      nonce += nonceStep;
      if (nonce >= 0x100000000) {
        nonce = threadId; // Reset with thread offset
      }
    }

    const duration = Date.now() - startTime;
    const hashrate = attempts / (duration / 1000);

    return {
      found: false,
      attempts,
      hashrate,
      duration,
    };
  }

  /**
   * Calculate block reward based on height
   */
  private calculateBlockReward(height: number): number {
    const initialReward = 5000000000; // 50 BTC in satoshis
    const halvingInterval = 210000; // Halve every 210,000 blocks
    
    const halvings = Math.floor(height / halvingInterval);
    
    if (halvings >= 64) {
      return 0; // No more rewards after 64 halvings
    }
    
    return Math.floor(initialReward / Math.pow(2, halvings));
  }

  /**
   * Get mining statistics
   */
  getStats(): {
    mining: boolean;
    threads: number;
    height: number;
    difficulty: number;
    target: string;
    blockReward: number;
  } {
    const height = this.blockchain.getHeight() + 1;
    const nextDifficulty = this.blockchain.getNextDifficulty();
    const target = bitsToTarget(nextDifficulty);
    const blockReward = this.calculateBlockReward(height);

    return {
      mining: this.mining,
      threads: this.threads,
      height,
      difficulty: Number(BigInt('0x1d00ffff') / target),
      target: target.toString(16),
      blockReward,
    };
  }

  /**
   * Validate mining result
   */
  validateMiningResult(block: Block): boolean {
    // Check proof of work
    const hash = calculateBlockHash(block.header);
    if (!checkProofOfWork(hash, block.header.bits)) {
      return false;
    }

    // Check merkle root
    const txHashes = block.transactions.map(tx => tx.txid!);
    const expectedMerkleRoot = calculateMerkleRoot(txHashes);
    if (block.header.merkleRoot !== expectedMerkleRoot) {
      return false;
    }

    return true;
  }

  /**
   * Estimate time to find block
   */
  estimateTimeToBlock(hashrate: number): number {
    const nextDifficulty = this.blockchain.getNextDifficulty();
    const target = bitsToTarget(nextDifficulty);
    const difficulty = Number(BigInt('0x1d00ffff') / target);
    
    // Average attempts needed = 2^difficulty
    const averageAttempts = Math.pow(2, 32) * difficulty;
    
    // Time in seconds
    return averageAttempts / hashrate;
  }
}

/**
 * Solo mining function
 */
export async function mineBlocks(
  blockchain: Blockchain,
  options: MiningOptions,
  blockCount: number = 1
): Promise<Block[]> {
  const miner = new Miner(blockchain, options);
  const minedBlocks: Block[] = [];

  for (let i = 0; i < blockCount; i++) {
    console.log(`Mining block ${i + 1}/${blockCount}...`);
    
    const candidate = miner.createMiningCandidate();
    const result = await miner.mineBlock(candidate);

    if (result.found && result.block) {
      const addResult = blockchain.addBlock(result.block);
      if (addResult.success) {
        minedBlocks.push(result.block);
        console.log(`Block ${i + 1} mined successfully!`);
      } else {
        console.error(`Failed to add block ${i + 1}: ${addResult.error}`);
        break;
      }
    } else {
      console.log(`Failed to mine block ${i + 1}`);
      break;
    }
  }

  return minedBlocks;
}

/**
 * Calculate network hashrate (simplified)
 */
export function calculateNetworkHashrate(blocks: Block[]): number {
  if (blocks.length < 2) return 0;

  const recentBlocks = blocks.slice(-10); // Last 10 blocks
  const timeDiff = recentBlocks[recentBlocks.length - 1].header.timestamp - 
                   recentBlocks[0].header.timestamp;

  if (timeDiff <= 0) return 0;

  // Average difficulty over the period
  let totalDifficulty = 0;
  for (const block of recentBlocks) {
    const target = bitsToTarget(block.header.bits);
    const difficulty = Number(BigInt('0x1d00ffff') / target);
    totalDifficulty += difficulty;
  }

  const avgDifficulty = totalDifficulty / recentBlocks.length;
  const expectedHashes = Math.pow(2, 32) * avgDifficulty * recentBlocks.length;

  return expectedHashes / timeDiff;
}
