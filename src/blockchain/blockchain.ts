import * as fs from 'fs';
import * as path from 'path';
import { Block, BlockHeader, Transaction, UTXO, ChainState } from '../types';
import { 
  createGenesisBlock, 
  validateBlockStructure, 
  validateBlockTransactions,
  validateBlockSequence,
  calculateBlockHash,
  getNextDifficultyTarget,
  calculateDifficulty,
  bitsToTarget
} from './block';
import { calculateTransactionId, isCoinbaseTransaction } from '../transaction/transaction';
import { bufferToHex } from '../crypto/hash';

export interface BlockchainOptions {
  dataDir: string;
  network: 'mainnet' | 'testnet' | 'regtest';
  maxReorgDepth?: number;
}

export class Blockchain {
  private blocks: Block[] = [];
  private blocksByHash: Map<string, Block> = new Map();
  private utxoSet: Map<string, UTXO> = new Map(); // outpoint -> UTXO
  private dataDir: string;
  private network: 'mainnet' | 'testnet' | 'regtest';
  private maxReorgDepth: number;

  constructor(options: BlockchainOptions) {
    this.dataDir = options.dataDir;
    this.network = options.network;
    this.maxReorgDepth = options.maxReorgDepth || 100;
    
    this.ensureDataDir();
    this.loadChain();
  }

  /**
   * Initialize blockchain with genesis block
   */
  private initialize(): void {
    const genesis = createGenesisBlock();
    this.addBlockToChain(genesis);
    this.saveChain();
  }

  /**
   * Get blockchain height
   */
  getHeight(): number {
    return this.blocks.length - 1;
  }

  /**
   * Get best block
   */
  getBestBlock(): Block | null {
    return this.blocks.length > 0 ? this.blocks[this.blocks.length - 1] : null;
  }

  /**
   * Get best block hash
   */
  getBestBlockHash(): string | null {
    const bestBlock = this.getBestBlock();
    return bestBlock ? bestBlock.header.hash! : null;
  }

  /**
   * Get block by hash
   */
  getBlock(hash: string): Block | null {
    return this.blocksByHash.get(hash) || null;
  }

  /**
   * Get block by height
   */
  getBlockByHeight(height: number): Block | null {
    return height >= 0 && height < this.blocks.length ? this.blocks[height] : null;
  }

  /**
   * Get block header by hash
   */
  getBlockHeader(hash: string): BlockHeader | null {
    const block = this.getBlock(hash);
    return block ? block.header : null;
  }

  /**
   * Add a new block to the blockchain
   */
  addBlock(block: Block): { success: boolean; error?: string } {
    const height = this.getHeight() + 1;
    const previousBlock = this.getBestBlock();

    // Validate block structure
    const structureValidation = validateBlockStructure(block);
    if (!structureValidation.valid) {
      return { success: false, error: structureValidation.error };
    }

    // Validate block sequence
    const sequenceValidation = validateBlockSequence(block, previousBlock, height);
    if (!sequenceValidation.valid) {
      return { success: false, error: sequenceValidation.error };
    }

    // Validate block transactions
    const transactionValidation = validateBlockTransactions(block);
    if (!transactionValidation.valid) {
      return { success: false, error: transactionValidation.error };
    }

    // Validate against UTXO set
    const utxoValidation = this.validateBlockUTXOs(block);
    if (!utxoValidation.valid) {
      return { success: false, error: utxoValidation.error };
    }

    // Add block to chain
    block.height = height;
    this.addBlockToChain(block);
    
    // Update UTXO set
    this.updateUTXOSet(block);
    
    // Save changes
    this.saveChain();

    return { success: true };
  }

  /**
   * Validate block against UTXO set
   */
  private validateBlockUTXOs(block: Block): { valid: boolean; error?: string } {
    const tempUTXOSet = new Map(this.utxoSet);

    for (let i = 0; i < block.transactions.length; i++) {
      const tx = block.transactions[i];

      // Skip coinbase transaction inputs
      if (i === 0) continue;

      // Check that all inputs exist and are unspent
      for (const input of tx.inputs) {
        const outpoint = `${input.txid}:${input.vout}`;
        const utxo = tempUTXOSet.get(outpoint);

        if (!utxo) {
          return { valid: false, error: `UTXO not found: ${outpoint}` };
        }

        // Remove from temp set (mark as spent)
        tempUTXOSet.delete(outpoint);
      }

      // Add new UTXOs from outputs
      for (let j = 0; j < tx.outputs.length; j++) {
        const output = tx.outputs[j];
        const outpoint = `${tx.txid}:${j}`;
        
        const newUTXO: UTXO = {
          txid: tx.txid!,
          vout: j,
          value: output.value,
          scriptPubKey: output.scriptPubKey,
          address: output.address,
          height: block.height,
          coinbase: i === 0,
        };

        tempUTXOSet.set(outpoint, newUTXO);
      }
    }

    return { valid: true };
  }

  /**
   * Update UTXO set with new block
   */
  private updateUTXOSet(block: Block): void {
    for (let i = 0; i < block.transactions.length; i++) {
      const tx = block.transactions[i];

      // Remove spent UTXOs (skip coinbase inputs)
      if (i > 0) {
        for (const input of tx.inputs) {
          const outpoint = `${input.txid}:${input.vout}`;
          this.utxoSet.delete(outpoint);
        }
      }

      // Add new UTXOs
      for (let j = 0; j < tx.outputs.length; j++) {
        const output = tx.outputs[j];
        const outpoint = `${tx.txid}:${j}`;
        
        const newUTXO: UTXO = {
          txid: tx.txid!,
          vout: j,
          value: output.value,
          scriptPubKey: output.scriptPubKey,
          address: output.address,
          height: block.height,
          coinbase: i === 0,
        };

        this.utxoSet.set(outpoint, newUTXO);
      }
    }
  }

  /**
   * Get UTXO by outpoint
   */
  getUTXO(txid: string, vout: number): UTXO | null {
    const outpoint = `${txid}:${vout}`;
    return this.utxoSet.get(outpoint) || null;
  }

  /**
   * Get all UTXOs for an address
   */
  getUTXOsForAddress(address: string): UTXO[] {
    const utxos: UTXO[] = [];
    
    for (const utxo of this.utxoSet.values()) {
      if (utxo.address === address) {
        utxos.push(utxo);
      }
    }
    
    return utxos;
  }

  /**
   * Get all UTXOs
   */
  getAllUTXOs(): UTXO[] {
    return Array.from(this.utxoSet.values());
  }

  /**
   * Get transaction by ID
   */
  getTransaction(txid: string): { transaction: Transaction | null; blockHash?: string; height?: number } {
    for (const block of this.blocks) {
      for (const tx of block.transactions) {
        if (tx.txid === txid) {
          return {
            transaction: tx,
            blockHash: block.header.hash,
            height: block.height,
          };
        }
      }
    }
    
    return { transaction: null };
  }

  /**
   * Get chain state
   */
  getChainState(): ChainState {
    const bestBlock = this.getBestBlock();
    
    if (!bestBlock) {
      throw new Error('No blocks in chain');
    }

    // Calculate total work (simplified)
    let totalWork = 0n;
    for (const block of this.blocks) {
      const target = bitsToTarget(block.header.bits);
      const work = (2n ** 256n) / (target + 1n);
      totalWork += work;
    }

    // Calculate median time (simplified - just use last block time)
    const medianTime = bestBlock.header.timestamp;

    return {
      height: this.getHeight(),
      bestBlockHash: bestBlock.header.hash!,
      totalWork: totalWork.toString(),
      medianTime,
      difficulty: calculateDifficulty(bestBlock.header.bits),
    };
  }

  /**
   * Get next block difficulty
   */
  getNextDifficulty(): number {
    return getNextDifficultyTarget(this.blocks, this.getHeight());
  }

  /**
   * Check if chain is valid
   */
  isValidChain(): boolean {
    if (this.blocks.length === 0) return false;

    // Check genesis block
    const genesis = this.blocks[0];
    if (genesis.height !== 0 || genesis.header.previousBlockHash !== '0'.repeat(64)) {
      return false;
    }

    // Check all blocks
    for (let i = 1; i < this.blocks.length; i++) {
      const block = this.blocks[i];
      const previousBlock = this.blocks[i - 1];

      // Validate structure
      const structureValidation = validateBlockStructure(block);
      if (!structureValidation.valid) return false;

      // Validate sequence
      const sequenceValidation = validateBlockSequence(block, previousBlock, i);
      if (!sequenceValidation.valid) return false;

      // Validate transactions
      const transactionValidation = validateBlockTransactions(block);
      if (!transactionValidation.valid) return false;
    }

    return true;
  }

  /**
   * Add block to internal chain structure
   */
  private addBlockToChain(block: Block): void {
    // Ensure block hash is calculated
    if (!block.header.hash) {
      block.header.hash = calculateBlockHash(block.header);
    }

    // Ensure transaction IDs are calculated
    for (const tx of block.transactions) {
      if (!tx.txid) {
        tx.txid = calculateTransactionId(tx);
      }
    }

    this.blocks.push(block);
    this.blocksByHash.set(block.header.hash, block);
  }

  /**
   * Ensure data directory exists
   */
  private ensureDataDir(): void {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  /**
   * Load blockchain from disk
   */
  private loadChain(): void {
    const chainFile = path.join(this.dataDir, 'chain.json');
    const utxoFile = path.join(this.dataDir, 'utxo.json');

    if (fs.existsSync(chainFile)) {
      try {
        const chainData = JSON.parse(fs.readFileSync(chainFile, 'utf8'));
        this.blocks = chainData.blocks || [];
        
        // Rebuild hash index
        this.blocksByHash.clear();
        for (const block of this.blocks) {
          this.blocksByHash.set(block.header.hash, block);
        }

        console.log(`Loaded ${this.blocks.length} blocks from disk`);
      } catch (error) {
        console.error('Failed to load chain:', error);
        this.initialize();
      }
    } else {
      this.initialize();
    }

    if (fs.existsSync(utxoFile)) {
      try {
        const utxoData = JSON.parse(fs.readFileSync(utxoFile, 'utf8'));
        this.utxoSet = new Map(Object.entries(utxoData));
        console.log(`Loaded ${this.utxoSet.size} UTXOs from disk`);
      } catch (error) {
        console.error('Failed to load UTXO set:', error);
        this.rebuildUTXOSet();
      }
    } else {
      this.rebuildUTXOSet();
    }
  }

  /**
   * Save blockchain to disk
   */
  private saveChain(): void {
    const chainFile = path.join(this.dataDir, 'chain.json');
    const utxoFile = path.join(this.dataDir, 'utxo.json');

    try {
      const chainData = {
        blocks: this.blocks,
        network: this.network,
        lastSaved: Date.now(),
      };

      fs.writeFileSync(chainFile, JSON.stringify(chainData, null, 2));

      // Save UTXO set
      const utxoData = Object.fromEntries(this.utxoSet);
      fs.writeFileSync(utxoFile, JSON.stringify(utxoData, null, 2));

    } catch (error) {
      console.error('Failed to save chain:', error);
    }
  }

  /**
   * Rebuild UTXO set from blockchain
   */
  private rebuildUTXOSet(): void {
    console.log('Rebuilding UTXO set...');
    this.utxoSet.clear();

    for (const block of this.blocks) {
      this.updateUTXOSet(block);
    }

    console.log(`Rebuilt UTXO set with ${this.utxoSet.size} UTXOs`);
  }

  /**
   * Get blockchain statistics
   */
  getStats(): {
    height: number;
    blocks: number;
    transactions: number;
    utxos: number;
    totalWork: string;
    difficulty: number;
  } {
    const chainState = this.getChainState();
    
    let totalTransactions = 0;
    for (const block of this.blocks) {
      totalTransactions += block.transactions.length;
    }

    return {
      height: chainState.height,
      blocks: this.blocks.length,
      transactions: totalTransactions,
      utxos: this.utxoSet.size,
      totalWork: chainState.totalWork,
      difficulty: chainState.difficulty,
    };
  }
}
