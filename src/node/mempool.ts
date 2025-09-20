import { Transaction, UTXO } from '../types';
import { verifyTransaction, calculateTransactionFee } from '../transaction/transaction';

export interface MempoolEntry {
  transaction: Transaction;
  addedTime: number;
  size: number;
  fee: number;
  feeRate: number;
  dependencies: Set<string>; // txids that this tx depends on
  dependents: Set<string>;   // txids that depend on this tx
}

export interface MempoolStats {
  size: number;
  bytes: number;
  usage: number;
  totalFees: number;
  maxFeeRate: number;
  minFeeRate: number;
}

export class Mempool {
  private entries: Map<string, MempoolEntry> = new Map();
  private maxSize: number;
  private maxBytes: number;
  private minFeeRate: number;

  constructor(
    maxSize: number = 5000,      // Max number of transactions
    maxBytes: number = 64000000, // Max 64MB
    minFeeRate: number = 1       // Min fee rate (satoshis per byte)
  ) {
    this.maxSize = maxSize;
    this.maxBytes = maxBytes;
    this.minFeeRate = minFeeRate;
  }

  /**
   * Add transaction to mempool
   */
  addTransaction(transaction: Transaction, utxoSet: Map<string, UTXO>): { success: boolean; error?: string } {
    const txid = transaction.txid!;

    // Check if already in mempool
    if (this.entries.has(txid)) {
      return { success: false, error: 'Transaction already in mempool' };
    }

    // Verify transaction
    if (!verifyTransaction(transaction)) {
      return { success: false, error: 'Invalid transaction signature' };
    }

    // Check inputs exist and are unspent
    const requiredUTXOs: UTXO[] = [];
    for (const input of transaction.inputs) {
      const outpoint = `${input.txid}:${input.vout}`;
      const utxo = utxoSet.get(outpoint) || this.findUTXOInMempool(input.txid, input.vout);
      
      if (!utxo) {
        return { success: false, error: `UTXO not found: ${outpoint}` };
      }

      // Check if already spent in mempool
      if (this.isUTXOSpentInMempool(input.txid, input.vout)) {
        return { success: false, error: `UTXO already spent: ${outpoint}` };
      }

      requiredUTXOs.push(utxo);
    }

    // Calculate transaction size and fee
    const size = this.estimateTransactionSize(transaction);
    const fee = calculateTransactionFee(transaction);
    const feeRate = fee / size;

    // Check minimum fee rate
    if (feeRate < this.minFeeRate) {
      return { success: false, error: `Fee rate too low: ${feeRate} < ${this.minFeeRate}` };
    }

    // Check mempool limits
    if (this.entries.size >= this.maxSize) {
      // Try to evict low fee transactions
      if (!this.evictLowFeeTransactions(feeRate)) {
        return { success: false, error: 'Mempool full and transaction fee too low' };
      }
    }

    const currentBytes = this.getTotalBytes();
    if (currentBytes + size > this.maxBytes) {
      if (!this.evictLowFeeTransactions(feeRate)) {
        return { success: false, error: 'Mempool full and transaction fee too low' };
      }
    }

    // Find dependencies
    const dependencies = new Set<string>();
    for (const input of transaction.inputs) {
      if (this.entries.has(input.txid)) {
        dependencies.add(input.txid);
      }
    }

    // Create mempool entry
    const entry: MempoolEntry = {
      transaction,
      addedTime: Date.now(),
      size,
      fee,
      feeRate,
      dependencies,
      dependents: new Set(),
    };

    // Update dependents of parent transactions
    for (const depTxid of dependencies) {
      const depEntry = this.entries.get(depTxid);
      if (depEntry) {
        depEntry.dependents.add(txid);
      }
    }

    this.entries.set(txid, entry);
    console.log(`Added transaction ${txid} to mempool (fee rate: ${feeRate.toFixed(2)} sat/byte)`);

    return { success: true };
  }

  /**
   * Remove transaction from mempool
   */
  removeTransaction(txid: string): boolean {
    const entry = this.entries.get(txid);
    if (!entry) return false;

    // Remove from dependents of parent transactions
    for (const depTxid of entry.dependencies) {
      const depEntry = this.entries.get(depTxid);
      if (depEntry) {
        depEntry.dependents.delete(txid);
      }
    }

    // Recursively remove dependent transactions
    for (const dependentTxid of entry.dependents) {
      this.removeTransaction(dependentTxid);
    }

    this.entries.delete(txid);
    console.log(`Removed transaction ${txid} from mempool`);
    return true;
  }

  /**
   * Remove transactions that are confirmed in block
   */
  removeConfirmedTransactions(blockTransactions: Transaction[]): void {
    for (const tx of blockTransactions) {
      if (tx.txid) {
        this.removeTransaction(tx.txid);
      }
    }
  }

  /**
   * Get transaction from mempool
   */
  getTransaction(txid: string): Transaction | null {
    const entry = this.entries.get(txid);
    return entry ? entry.transaction : null;
  }

  /**
   * Check if transaction is in mempool
   */
  hasTransaction(txid: string): boolean {
    return this.entries.has(txid);
  }

  /**
   * Get all transactions
   */
  getAllTransactions(): Transaction[] {
    return Array.from(this.entries.values()).map(entry => entry.transaction);
  }

  /**
   * Get transactions ordered by fee rate (highest first)
   */
  getTransactionsByFeeRate(limit?: number): Transaction[] {
    const sorted = Array.from(this.entries.values())
      .sort((a, b) => b.feeRate - a.feeRate);
    
    if (limit) {
      return sorted.slice(0, limit).map(entry => entry.transaction);
    }
    
    return sorted.map(entry => entry.transaction);
  }

  /**
   * Get transactions for mining (respecting dependencies)
   */
  getTransactionsForMining(maxSize: number, maxWeight: number): Transaction[] {
    const candidates: MempoolEntry[] = [];
    const included = new Set<string>();
    
    // Get all transactions sorted by fee rate
    const sortedEntries = Array.from(this.entries.values())
      .sort((a, b) => b.feeRate - a.feeRate);

    let totalSize = 0;
    let totalWeight = 0;

    for (const entry of sortedEntries) {
      // Check if we can include this transaction
      if (totalSize + entry.size > maxSize || totalWeight + entry.size * 4 > maxWeight) {
        break;
      }

      // Check if all dependencies are included
      let canInclude = true;
      for (const depTxid of entry.dependencies) {
        if (!included.has(depTxid)) {
          canInclude = false;
          break;
        }
      }

      if (canInclude) {
        candidates.push(entry);
        included.add(entry.transaction.txid!);
        totalSize += entry.size;
        totalWeight += entry.size * 4; // Simplified weight calculation
      }
    }

    return candidates.map(entry => entry.transaction);
  }

  /**
   * Get mempool statistics
   */
  getStats(): MempoolStats {
    const entries = Array.from(this.entries.values());
    
    if (entries.length === 0) {
      return {
        size: 0,
        bytes: 0,
        usage: 0,
        totalFees: 0,
        maxFeeRate: 0,
        minFeeRate: 0,
      };
    }

    const totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    const totalFees = entries.reduce((sum, entry) => sum + entry.fee, 0);
    const feeRates = entries.map(entry => entry.feeRate);

    return {
      size: entries.length,
      bytes: totalBytes,
      usage: (totalBytes / this.maxBytes) * 100,
      totalFees,
      maxFeeRate: Math.max(...feeRates),
      minFeeRate: Math.min(...feeRates),
    };
  }

  /**
   * Clear mempool
   */
  clear(): void {
    this.entries.clear();
    console.log('Mempool cleared');
  }

  /**
   * Find UTXO in mempool transactions
   */
  private findUTXOInMempool(txid: string, vout: number): UTXO | null {
    const entry = this.entries.get(txid);
    if (!entry) return null;

    const transaction = entry.transaction;
    if (vout >= transaction.outputs.length) return null;

    const output = transaction.outputs[vout];
    return {
      txid,
      vout,
      value: output.value,
      scriptPubKey: output.scriptPubKey,
      address: output.address,
      height: 0, // Unconfirmed
      coinbase: false,
    };
  }

  /**
   * Check if UTXO is spent in mempool
   */
  private isUTXOSpentInMempool(txid: string, vout: number): boolean {
    for (const entry of this.entries.values()) {
      for (const input of entry.transaction.inputs) {
        if (input.txid === txid && input.vout === vout) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Estimate transaction size
   */
  private estimateTransactionSize(tx: Transaction): number {
    let size = 4; // version
    size += this.encodeVarIntSize(tx.inputs.length);
    
    for (const input of tx.inputs) {
      size += 32; // txid
      size += 4;  // vout
      size += this.encodeVarIntSize(input.scriptSig.length / 2);
      size += input.scriptSig.length / 2;
      size += 4;  // sequence
    }
    
    size += this.encodeVarIntSize(tx.outputs.length);
    
    for (const output of tx.outputs) {
      size += 8; // value
      size += this.encodeVarIntSize(output.scriptPubKey.length / 2);
      size += output.scriptPubKey.length / 2;
    }
    
    size += 4; // locktime
    
    return size;
  }

  /**
   * Get variable length integer size
   */
  private encodeVarIntSize(value: number): number {
    if (value < 0xfd) return 1;
    if (value <= 0xffff) return 3;
    if (value <= 0xffffffff) return 5;
    return 9;
  }

  /**
   * Get total bytes in mempool
   */
  private getTotalBytes(): number {
    return Array.from(this.entries.values()).reduce((sum, entry) => sum + entry.size, 0);
  }

  /**
   * Evict low fee transactions to make room
   */
  private evictLowFeeTransactions(requiredFeeRate: number): boolean {
    const sortedEntries = Array.from(this.entries.values())
      .sort((a, b) => a.feeRate - b.feeRate); // Lowest fee rate first

    let evicted = false;

    for (const entry of sortedEntries) {
      if (entry.feeRate < requiredFeeRate) {
        this.removeTransaction(entry.transaction.txid!);
        evicted = true;
      } else {
        break; // All remaining have higher fee rates
      }
    }

    return evicted;
  }

  /**
   * Get orphan transactions (transactions with missing inputs)
   */
  getOrphanTransactions(): Transaction[] {
    const orphans: Transaction[] = [];

    for (const entry of this.entries.values()) {
      for (const depTxid of entry.dependencies) {
        if (!this.entries.has(depTxid)) {
          orphans.push(entry.transaction);
          break;
        }
      }
    }

    return orphans;
  }

  /**
   * Estimate fee for transaction priority
   */
  estimateFee(targetBlocks: number): number {
    const entries = Array.from(this.entries.values())
      .sort((a, b) => b.feeRate - a.feeRate);

    if (entries.length === 0) return this.minFeeRate;

    // Simple estimation: use median fee rate of top transactions
    const sampleSize = Math.min(entries.length, targetBlocks * 100);
    const sample = entries.slice(0, sampleSize);
    
    if (sample.length === 0) return this.minFeeRate;

    const medianIndex = Math.floor(sample.length / 2);
    return sample[medianIndex].feeRate;
  }
}
