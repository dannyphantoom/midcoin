import * as path from 'path';
import { EventEmitter } from 'events';
import { Blockchain } from '../blockchain/blockchain';
import { P2PNetwork, P2PNetworkOptions } from '../network/p2p';
import { Miner, MiningOptions } from '../mining/miner';
import { Mempool } from './mempool';
import { Wallet } from '../wallet/wallet';
import { Config, Block, Transaction, UTXO, Peer } from '../types';
import { MESSAGE_COMMANDS, InvItem } from '../network/protocol';

export interface NodeOptions {
  dataDir: string;
  network: 'mainnet' | 'testnet' | 'regtest';
  rpcPort?: number;
  p2pPort?: number;
  maxConnections?: number;
  mining?: boolean;
  miningAddress?: string;
  seedNodes?: string[];
  wallet?: boolean;
}

export class MidCoinNode extends EventEmitter {
  private config: NodeOptions;
  private blockchain: Blockchain;
  private p2pNetwork: P2PNetwork;
  private mempool: Mempool;
  private miner?: Miner;
  private wallet?: Wallet;
  private running = false;
  private syncInProgress = false;

  constructor(options: NodeOptions) {
    super();
    this.config = {
      rpcPort: 8332,
      p2pPort: 8333,
      maxConnections: 8,
      mining: false,
      ...options,
    };

    // Initialize blockchain
    this.blockchain = new Blockchain({
      dataDir: path.join(this.config.dataDir, 'blockchain'),
      network: this.config.network,
    });

    // Initialize mempool
    this.mempool = new Mempool();

    // Initialize P2P network
    const p2pOptions: P2PNetworkOptions = {
      port: this.config.p2pPort!,
      maxConnections: this.config.maxConnections!,
      network: this.config.network,
      seedNodes: this.config.seedNodes,
    };
    this.p2pNetwork = new P2PNetwork(p2pOptions);

    // Initialize wallet if requested
    if (this.config.wallet) {
      const walletPath = path.join(this.config.dataDir, 'wallet');
      this.wallet = Wallet.create(this.config.network);
    }

    // Initialize miner if enabled
    if (this.config.mining && this.config.miningAddress) {
      const miningOptions: MiningOptions = {
        minerAddress: this.config.miningAddress,
        minerScriptPubKey: this.createMinerScript(this.config.miningAddress),
      };
      this.miner = new Miner(this.blockchain, miningOptions);
    }

    this.setupEventHandlers();
  }

  /**
   * Start the node
   */
  async start(): Promise<void> {
    if (this.running) {
      throw new Error('Node is already running');
    }

    console.log('Starting MidCoin node...');
    console.log(`Network: ${this.config.network}`);
    console.log(`Data directory: ${this.config.dataDir}`);
    console.log(`Blockchain height: ${this.blockchain.getHeight()}`);

    try {
      // Start P2P network
      await this.p2pNetwork.start();
      this.p2pNetwork.setStartHeight(this.blockchain.getHeight());

      this.running = true;
      
      // Start sync process
      this.startSync();

      // Start mining if enabled
      if (this.miner) {
        console.log('Starting mining...');
        this.miner.startMining().catch(error => {
          console.error('Mining error:', error);
        });
      }

      console.log('Node started successfully');
      this.emit('started');

    } catch (error) {
      console.error('Failed to start node:', error);
      throw error;
    }
  }

  /**
   * Stop the node
   */
  async stop(): Promise<void> {
    if (!this.running) return;

    console.log('Stopping MidCoin node...');

    this.running = false;

    // Stop mining
    if (this.miner) {
      this.miner.stopMining();
    }

    // Stop P2P network
    await this.p2pNetwork.stop();

    console.log('Node stopped');
    this.emit('stopped');
  }

  /**
   * Get node status
   */
  getStatus(): {
    running: boolean;
    syncing: boolean;
    connections: number;
    height: number;
    mempoolSize: number;
    mining: boolean;
    hashrate?: number;
  } {
    const networkStats = this.p2pNetwork.getNetworkStats();
    const mempoolStats = this.mempool.getStats();

    return {
      running: this.running,
      syncing: this.syncInProgress,
      connections: networkStats.connections,
      height: this.blockchain.getHeight(),
      mempoolSize: mempoolStats.size,
      mining: this.miner?.isMining() || false,
    };
  }

  /**
   * Get blockchain instance
   */
  getBlockchain(): Blockchain {
    return this.blockchain;
  }

  /**
   * Get mempool instance
   */
  getMempool(): Mempool {
    return this.mempool;
  }

  /**
   * Get wallet instance
   */
  getWallet(): Wallet | undefined {
    return this.wallet;
  }

  /**
   * Submit transaction to network
   */
  submitTransaction(transaction: Transaction): { success: boolean; error?: string } {
    // Add to mempool
    const result = this.mempool.addTransaction(transaction, new Map(this.blockchain.getAllUTXOs().map(utxo => 
      [`${utxo.txid}:${utxo.vout}`, utxo]
    )));

    if (result.success) {
      // Broadcast to network
      this.p2pNetwork.announceTransaction(transaction);
      console.log(`Transaction ${transaction.txid} submitted to network`);
    }

    return result;
  }

  /**
   * Get transaction
   */
  getTransaction(txid: string): { transaction: Transaction | null; confirmed: boolean; height?: number } {
    // Check mempool first
    const mempoolTx = this.mempool.getTransaction(txid);
    if (mempoolTx) {
      return { transaction: mempoolTx, confirmed: false };
    }

    // Check blockchain
    const result = this.blockchain.getTransaction(txid);
    return {
      transaction: result.transaction,
      confirmed: result.transaction !== null,
      height: result.height,
    };
  }

  /**
   * Get UTXOs for address
   */
  getUTXOsForAddress(address: string): UTXO[] {
    return this.blockchain.getUTXOsForAddress(address);
  }

  /**
   * Get balance for address
   */
  getBalance(address: string): { confirmed: number; unconfirmed: number } {
    const utxos = this.getUTXOsForAddress(address);
    let confirmed = 0;
    
    for (const utxo of utxos) {
      if (utxo.height && utxo.height > 0) {
        confirmed += utxo.value;
      }
    }

    // Check unconfirmed (mempool) balance
    let unconfirmed = 0;
    const mempoolTxs = this.mempool.getAllTransactions();
    
    for (const tx of mempoolTxs) {
      for (const output of tx.outputs) {
        if (output.address === address) {
          unconfirmed += output.value;
        }
      }
      
      // Subtract spent UTXOs
      for (const input of tx.inputs) {
        const utxo = this.blockchain.getUTXO(input.txid, input.vout);
        if (utxo && utxo.address === address) {
          unconfirmed -= utxo.value;
        }
      }
    }

    return { confirmed, unconfirmed };
  }

  /**
   * Get connected peers
   */
  getPeers(): Peer[] {
    return this.p2pNetwork.getConnectedPeers();
  }

  /**
   * Get node statistics
   */
  getStats(): {
    blockchain: any;
    mempool: any;
    network: any;
    mining?: any;
  } {
    return {
      blockchain: this.blockchain.getStats(),
      mempool: this.mempool.getStats(),
      network: this.p2pNetwork.getNetworkStats(),
      mining: this.miner?.getStats(),
    };
  }

  /**
   * Setup event handlers
   */
  private setupEventHandlers(): void {
    // P2P network events
    this.p2pNetwork.on('peer:connected', (peer: Peer) => {
      console.log(`Peer connected: ${peer.host}:${peer.port}`);
      this.emit('peer:connected', peer);
    });

    this.p2pNetwork.on('peer:disconnected', (peer: Peer) => {
      console.log(`Peer disconnected: ${peer.host}:${peer.port}`);
      this.emit('peer:disconnected', peer);
    });

    this.p2pNetwork.on('inv', (data: { peer: Peer; items: InvItem[] }) => {
      this.handleInventoryMessage(data.peer, data.items);
    });

    this.p2pNetwork.on('getdata', (data: { peer: Peer; items: InvItem[] }) => {
      this.handleGetDataMessage(data.peer, data.items);
    });

    this.p2pNetwork.on('block', (data: { peer: Peer; blockData: Buffer }) => {
      this.handleBlockMessage(data.peer, data.blockData);
    });

    this.p2pNetwork.on('transaction', (data: { peer: Peer; txData: Buffer }) => {
      this.handleTransactionMessage(data.peer, data.txData);
    });
  }

  /**
   * Start blockchain synchronization
   */
  private startSync(): void {
    if (this.syncInProgress) return;

    const peers = this.p2pNetwork.getConnectedPeers();
    if (peers.length === 0) {
      // Try again later
      setTimeout(() => this.startSync(), 5000);
      return;
    }

    this.syncInProgress = true;
    console.log('Starting blockchain sync...');
    
    // Request headers from peers (simplified sync)
    // In a real implementation, this would be more sophisticated
    this.requestBlocks();
  }

  /**
   * Request blocks from peers
   */
  private requestBlocks(): void {
    const bestBlock = this.blockchain.getBestBlock();
    if (!bestBlock) return;

    // Request next blocks (simplified)
    const requestHashes: string[] = [];
    // In a real implementation, we would use getheaders and implement proper sync logic
    
    if (requestHashes.length > 0) {
      this.p2pNetwork.requestBlocks(requestHashes);
    }
  }

  /**
   * Handle inventory message
   */
  private handleInventoryMessage(peer: Peer, items: InvItem[]): void {
    const getDataItems: InvItem[] = [];

    for (const item of items) {
      if (item.type === 1) { // MSG_TX
        if (!this.mempool.hasTransaction(item.hash) && !this.blockchain.getTransaction(item.hash).transaction) {
          getDataItems.push(item);
        }
      } else if (item.type === 2) { // MSG_BLOCK
        if (!this.blockchain.getBlock(item.hash)) {
          getDataItems.push(item);
        }
      }
    }

    if (getDataItems.length > 0) {
      const payload = this.p2pNetwork['protocol'].createGetDataMessage(getDataItems);
      this.p2pNetwork.sendToPeer(peer.id, MESSAGE_COMMANDS.GETDATA, payload);
    }
  }

  /**
   * Handle getdata message
   */
  private handleGetDataMessage(peer: Peer, items: InvItem[]): void {
    for (const item of items) {
      if (item.type === 1) { // MSG_TX
        const tx = this.mempool.getTransaction(item.hash) || 
                   this.blockchain.getTransaction(item.hash).transaction;
        
        if (tx) {
          // Send transaction (would need to serialize)
          console.log(`Sending transaction ${item.hash} to peer ${peer.host}`);
        }
      } else if (item.type === 2) { // MSG_BLOCK
        const block = this.blockchain.getBlock(item.hash);
        
        if (block) {
          // Send block (would need to serialize)
          console.log(`Sending block ${item.hash} to peer ${peer.host}`);
        }
      }
    }
  }

  /**
   * Handle block message
   */
  private handleBlockMessage(peer: Peer, blockData: Buffer): void {
    try {
      // Parse block from data (would need proper serialization)
      console.log(`Received block from peer ${peer.host}:${peer.port}`);
      
      // Add block to blockchain
      // const result = this.blockchain.addBlock(block);
      
      // if (result.success) {
      //   // Remove confirmed transactions from mempool
      //   this.mempool.removeConfirmedTransactions(block.transactions);
      //   
      //   // Announce to other peers
      //   this.p2pNetwork.announceBlock(block);
      //   
      //   console.log(`New block added at height ${this.blockchain.getHeight()}`);
      //   this.emit('block:new', block);
      // }
    } catch (error) {
      console.error('Failed to process block:', error);
    }
  }

  /**
   * Handle transaction message
   */
  private handleTransactionMessage(peer: Peer, txData: Buffer): void {
    try {
      // Parse transaction from data (would need proper serialization)
      console.log(`Received transaction from peer ${peer.host}:${peer.port}`);
      
      // Add to mempool
      // const result = this.submitTransaction(transaction);
      
      // if (result.success) {
      //   console.log(`New transaction added to mempool: ${transaction.txid}`);
      //   this.emit('transaction:new', transaction);
      // }
    } catch (error) {
      console.error('Failed to process transaction:', error);
    }
  }

  /**
   * Create miner script for address
   */
  private createMinerScript(address: string): string {
    // This would create a proper P2PKH script for the mining address
    // For now, return a placeholder
    return '76a914' + '00'.repeat(20) + '88ac'; // OP_DUP OP_HASH160 <20 bytes> OP_EQUALVERIFY OP_CHECKSIG
  }
}
