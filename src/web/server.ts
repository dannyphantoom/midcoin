import express from 'express';
import * as path from 'path';
import { MidCoinNode } from '../node/node';
import { Wallet } from '../wallet/wallet';
import { Transaction, UTXO } from '../types';

export interface WebServerOptions {
  port: number;
  node: MidCoinNode;
}

export class WebServer {
  private app: express.Application;
  private node: MidCoinNode;
  private port: number;

  constructor(options: WebServerOptions) {
    this.node = options.node;
    this.port = options.port;
    this.app = express();

    this.setupMiddleware();
    this.setupRoutes();
  }

  /**
   * Start the web server
   */
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.app.listen(this.port, (err?: Error) => {
        if (err) {
          reject(err);
        } else {
          console.log(`Web server listening on port ${this.port}`);
          console.log(`Web interface: http://localhost:${this.port}`);
          resolve();
        }
      });
    });
  }

  /**
   * Setup middleware
   */
  private setupMiddleware(): void {
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(express.static(path.join(__dirname, 'public')));
  }

  /**
   * Setup routes
   */
  private setupRoutes(): void {
    // Serve main page
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });

    // API Routes
    this.app.get('/api/status', this.getStatus.bind(this));
    this.app.get('/api/stats', this.getStats.bind(this));
    this.app.get('/api/blockchain/info', this.getBlockchainInfo.bind(this));
    this.app.get('/api/block/:hash', this.getBlock.bind(this));
    this.app.get('/api/transaction/:txid', this.getTransaction.bind(this));
    this.app.get('/api/address/:address/balance', this.getAddressBalance.bind(this));
    this.app.get('/api/address/:address/utxos', this.getAddressUtxos.bind(this));
    this.app.post('/api/transaction/submit', this.submitTransaction.bind(this));
    
    // Wallet routes
    this.app.get('/api/wallet/info', this.getWalletInfo.bind(this));
    this.app.get('/api/wallet/addresses', this.getWalletAddresses.bind(this));
    this.app.get('/api/wallet/balance', this.getWalletBalance.bind(this));
    this.app.post('/api/wallet/newaddress', this.createNewAddress.bind(this));
    this.app.post('/api/wallet/send', this.sendTransaction.bind(this));

    // Mining routes
    this.app.get('/api/mining/info', this.getMiningInfo.bind(this));
    this.app.post('/api/mining/start', this.startMining.bind(this));
    this.app.post('/api/mining/stop', this.stopMining.bind(this));

    // Network routes
    this.app.get('/api/network/peers', this.getPeers.bind(this));
    this.app.get('/api/mempool/info', this.getMempoolInfo.bind(this));
  }

  /**
   * Get node status
   */
  private getStatus(req: express.Request, res: express.Response): void {
    const status = this.node.getStatus();
    res.json(status);
  }

  /**
   * Get node statistics
   */
  private getStats(req: express.Request, res: express.Response): void {
    const stats = this.node.getStats();
    res.json(stats);
  }

  /**
   * Get blockchain info
   */
  private getBlockchainInfo(req: express.Request, res: express.Response): void {
    const blockchain = this.node.getBlockchain();
    const chainState = blockchain.getChainState();
    const stats = blockchain.getStats();

    res.json({
      height: chainState.height,
      bestBlockHash: chainState.bestBlockHash,
      difficulty: chainState.difficulty,
      totalWork: chainState.totalWork,
      medianTime: chainState.medianTime,
      blocks: stats.blocks,
      transactions: stats.transactions,
      utxos: stats.utxos,
    });
  }

  /**
   * Get block by hash
   */
  private getBlock(req: express.Request, res: express.Response): void {
    const { hash } = req.params;
    const blockchain = this.node.getBlockchain();
    const block = blockchain.getBlock(hash);

    if (!block) {
      res.status(404).json({ error: 'Block not found' });
      return;
    }

    res.json(block);
  }

  /**
   * Get transaction by ID
   */
  private getTransaction(req: express.Request, res: express.Response): void {
    const { txid } = req.params;
    const result = this.node.getTransaction(txid);

    if (!result.transaction) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    res.json({
      transaction: result.transaction,
      confirmed: result.confirmed,
      height: result.height,
    });
  }

  /**
   * Get address balance
   */
  private getAddressBalance(req: express.Request, res: express.Response): void {
    const { address } = req.params;
    const balance = this.node.getBalance(address);
    res.json(balance);
  }

  /**
   * Get address UTXOs
   */
  private getAddressUtxos(req: express.Request, res: express.Response): void {
    const { address } = req.params;
    const utxos = this.node.getUTXOsForAddress(address);
    res.json(utxos);
  }

  /**
   * Submit transaction
   */
  private submitTransaction(req: express.Request, res: express.Response): void {
    try {
      const transaction: Transaction = req.body;
      const result = this.node.submitTransaction(transaction);

      if (result.success) {
        res.json({ success: true, txid: transaction.txid });
      } else {
        res.status(400).json({ success: false, error: result.error });
      }
    } catch (error) {
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  }

  /**
   * Get wallet info
   */
  private getWalletInfo(req: express.Request, res: express.Response): void {
    const wallet = this.node.getWallet();
    
    if (!wallet) {
      res.status(404).json({ error: 'Wallet not available' });
      return;
    }

    const info = wallet.getInfo();
    res.json(info);
  }

  /**
   * Get wallet addresses
   */
  private getWalletAddresses(req: express.Request, res: express.Response): void {
    const wallet = this.node.getWallet();
    
    if (!wallet) {
      res.status(404).json({ error: 'Wallet not available' });
      return;
    }

    const addresses = wallet.getAddresses();
    res.json(addresses);
  }

  /**
   * Get wallet balance
   */
  private getWalletBalance(req: express.Request, res: express.Response): void {
    const wallet = this.node.getWallet();
    
    if (!wallet) {
      res.status(404).json({ error: 'Wallet not available' });
      return;
    }

    const addresses = wallet.getAddresses();
    let confirmed = 0;
    let unconfirmed = 0;

    for (const addr of addresses) {
      const balance = this.node.getBalance(addr.address);
      confirmed += balance.confirmed;
      unconfirmed += balance.unconfirmed;
    }

    res.json({ confirmed, unconfirmed, total: confirmed + unconfirmed });
  }

  /**
   * Create new address
   */
  private createNewAddress(req: express.Request, res: express.Response): void {
    const wallet = this.node.getWallet();
    
    if (!wallet) {
      res.status(404).json({ error: 'Wallet not available' });
      return;
    }

    try {
      const { label } = req.body;
      const address = wallet.generateNewAddress(label);
      res.json(address);
    } catch (error) {
      res.status(500).json({ error: 'Failed to create address' });
    }
  }

  /**
   * Send transaction
   */
  private sendTransaction(req: express.Request, res: express.Response): void {
    const wallet = this.node.getWallet();
    
    if (!wallet) {
      res.status(404).json({ error: 'Wallet not available' });
      return;
    }

    try {
      const { toAddress, amount, feeRate } = req.body;
      
      // Get UTXOs
      const utxos = this.node.getUTXOsForAddress(''); // Would need to get all wallet UTXOs
      
      // Create transaction
      const outputs = [{ address: toAddress, value: amount }];
      const transaction = wallet.createTransaction(outputs, utxos, feeRate || 1);
      
      // Submit to network
      const result = this.node.submitTransaction(transaction);
      
      if (result.success) {
        res.json({ success: true, txid: transaction.txid });
      } else {
        res.status(400).json({ success: false, error: result.error });
      }
    } catch (error) {
      res.status(500).json({ success: false, error: 'Failed to send transaction' });
    }
  }

  /**
   * Get mining info
   */
  private getMiningInfo(req: express.Request, res: express.Response): void {
    // Mining info would come from the miner
    res.json({
      mining: false,
      hashrate: 0,
      difficulty: 0,
    });
  }

  /**
   * Start mining
   */
  private startMining(req: express.Request, res: express.Response): void {
    res.json({ success: false, error: 'Mining control not implemented in web interface' });
  }

  /**
   * Stop mining
   */
  private stopMining(req: express.Request, res: express.Response): void {
    res.json({ success: false, error: 'Mining control not implemented in web interface' });
  }

  /**
   * Get connected peers
   */
  private getPeers(req: express.Request, res: express.Response): void {
    const peers = this.node.getPeers();
    res.json(peers);
  }

  /**
   * Get mempool info
   */
  private getMempoolInfo(req: express.Request, res: express.Response): void {
    const mempool = this.node.getMempool();
    const stats = mempool.getStats();
    res.json(stats);
  }
}
