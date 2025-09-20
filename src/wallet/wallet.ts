import * as fs from 'fs';
import * as path from 'path';
import { 
  generateNewPrivateKey, 
  importPrivateKeyFromWIF, 
  exportPrivateKeyToWIF,
  createP2PKHAddress,
  validateAddress,
  getHash160FromAddress 
} from './keys';
import { PrivateKey, Address, UTXO, Transaction } from '../types';
import { randomBytes, pbkdf2, sha256 } from '../crypto/hash';

export interface WalletData {
  version: number;
  encryptedSeed?: string;
  keys: {
    privateKey: string;
    address: string;
    label?: string;
    created: number;
  }[];
  addresses: {
    address: string;
    type: 'p2pkh' | 'p2sh';
    watchOnly: boolean;
    label?: string;
  }[];
  transactions: string[]; // Transaction IDs
  settings: {
    network: 'mainnet' | 'testnet';
    autoGenerate: boolean;
    gapLimit: number;
  };
}

export class Wallet {
  private data: WalletData;
  private filePath?: string;
  private password?: string;

  constructor(network: 'mainnet' | 'testnet' = 'mainnet') {
    this.data = {
      version: 1,
      keys: [],
      addresses: [],
      transactions: [],
      settings: {
        network,
        autoGenerate: true,
        gapLimit: 20,
      },
    };
  }

  /**
   * Create a new wallet with a generated key
   */
  static create(network: 'mainnet' | 'testnet' = 'mainnet'): Wallet {
    const wallet = new Wallet(network);
    wallet.generateNewAddress('Default');
    return wallet;
  }

  /**
   * Load wallet from file
   */
  static load(filePath: string, password?: string): Wallet {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Wallet file not found: ${filePath}`);
    }

    const wallet = new Wallet();
    wallet.filePath = filePath;
    wallet.password = password;

    const fileContent = fs.readFileSync(filePath, 'utf8');
    
    try {
      const data = JSON.parse(fileContent);
      
      if (data.encryptedSeed && !password) {
        throw new Error('Wallet is encrypted, password required');
      }

      // TODO: Implement encryption/decryption for encrypted wallets
      wallet.data = data;
      
    } catch (error) {
      throw new Error(`Failed to parse wallet file: ${error}`);
    }

    return wallet;
  }

  /**
   * Save wallet to file
   */
  save(filePath?: string, password?: string): void {
    const targetPath = filePath || this.filePath;
    
    if (!targetPath) {
      throw new Error('No file path specified');
    }

    // Ensure directory exists
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // TODO: Implement encryption if password provided
    if (password) {
      this.data.encryptedSeed = 'encrypted'; // Placeholder
    }

    fs.writeFileSync(targetPath, JSON.stringify(this.data, null, 2));
    this.filePath = targetPath;
    this.password = password;
  }

  /**
   * Generate a new address
   */
  generateNewAddress(label?: string): Address {
    const privateKey = generateNewPrivateKey();
    const address = createP2PKHAddress(privateKey.publicKey, this.data.settings.network);
    
    this.data.keys.push({
      privateKey: privateKey.key,
      address: address.address,
      label,
      created: Date.now(),
    });

    this.data.addresses.push({
      address: address.address,
      type: 'p2pkh',
      watchOnly: false,
      label,
    });

    return address;
  }

  /**
   * Import private key
   */
  importPrivateKey(wif: string, label?: string): Address {
    const privateKey = importPrivateKeyFromWIF(wif);
    const address = createP2PKHAddress(privateKey.publicKey, this.data.settings.network);
    
    // Check if already exists
    const existing = this.data.keys.find(k => k.address === address.address);
    if (existing) {
      throw new Error('Private key already exists in wallet');
    }

    this.data.keys.push({
      privateKey: privateKey.key,
      address: address.address,
      label,
      created: Date.now(),
    });

    this.data.addresses.push({
      address: address.address,
      type: 'p2pkh',
      watchOnly: false,
      label,
    });

    return address;
  }

  /**
   * Import watch-only address
   */
  importWatchOnlyAddress(address: string, label?: string): void {
    const validation = validateAddress(address);
    if (!validation.valid) {
      throw new Error('Invalid address');
    }

    // Check if already exists
    const existing = this.data.addresses.find(a => a.address === address);
    if (existing) {
      throw new Error('Address already exists in wallet');
    }

    this.data.addresses.push({
      address,
      type: validation.type!,
      watchOnly: true,
      label,
    });
  }

  /**
   * Export private key to WIF
   */
  exportPrivateKey(address: string): string {
    const keyData = this.data.keys.find(k => k.address === address);
    if (!keyData) {
      throw new Error('Private key not found for address');
    }

    const privateKey: PrivateKey = {
      key: keyData.privateKey,
      publicKey: {
        x: '', // Will be derived
        y: '', // Will be derived
        compressed: true,
      },
    };

    return exportPrivateKeyToWIF(privateKey, this.data.settings.network);
  }

  /**
   * Get all addresses
   */
  getAddresses(): Address[] {
    return this.data.addresses.map(addr => ({
      address: addr.address,
      type: addr.type,
      hash160: '', // TODO: Calculate from address
    }));
  }

  /**
   * Get private key for address
   */
  getPrivateKey(address: string): string | null {
    const keyData = this.data.keys.find(k => k.address === address);
    return keyData ? keyData.privateKey : null;
  }

  /**
   * Check if address belongs to wallet
   */
  isOwnAddress(address: string): boolean {
    return this.data.addresses.some(a => a.address === address);
  }

  /**
   * Get wallet balance (requires UTXO data)
   */
  getBalance(utxos: UTXO[]): { confirmed: number; unconfirmed: number } {
    const myAddresses = new Set(this.data.addresses.map(a => a.address));
    
    let confirmed = 0;
    let unconfirmed = 0;

    for (const utxo of utxos) {
      if (myAddresses.has(utxo.address || '')) {
        if (utxo.height && utxo.height > 0) {
          confirmed += utxo.value;
        } else {
          unconfirmed += utxo.value;
        }
      }
    }

    return { confirmed, unconfirmed };
  }

  /**
   * Get spendable UTXOs for the wallet
   */
  getSpendableUTXOs(utxos: UTXO[]): UTXO[] {
    const myAddresses = new Set(this.data.addresses.map(a => a.address));
    
    return utxos.filter(utxo => 
      myAddresses.has(utxo.address || '') && 
      utxo.height && 
      utxo.height > 0
    );
  }

  /**
   * Create a transaction (basic implementation)
   */
  createTransaction(outputs: { address: string; value: number }[], utxos: UTXO[], feeRate: number = 1): Transaction {
    const spendableUTXOs = this.getSpendableUTXOs(utxos);
    
    // Calculate total output value
    const totalOutput = outputs.reduce((sum, output) => sum + output.value, 0);
    
    // Select UTXOs (simple greedy selection)
    const selectedUTXOs: UTXO[] = [];
    let totalInput = 0;
    
    for (const utxo of spendableUTXOs) {
      selectedUTXOs.push(utxo);
      totalInput += utxo.value;
      
      if (totalInput >= totalOutput) {
        break;
      }
    }
    
    if (totalInput < totalOutput) {
      throw new Error('Insufficient funds');
    }
    
    // Estimate fee (simplified)
    const estimatedSize = selectedUTXOs.length * 148 + outputs.length * 34 + 10;
    const fee = Math.ceil(estimatedSize * feeRate);
    
    if (totalInput < totalOutput + fee) {
      throw new Error('Insufficient funds for fee');
    }
    
    // Create transaction
    const transaction: Transaction = {
      version: 1,
      inputs: selectedUTXOs.map(utxo => ({
        txid: utxo.txid,
        vout: utxo.vout,
        scriptSig: '', // Will be filled during signing
        sequence: 0xffffffff,
        prevOutput: {
          value: utxo.value,
          scriptPubKey: utxo.scriptPubKey,
          address: utxo.address,
        },
      })),
      outputs: outputs.map(output => ({
        value: output.value,
        scriptPubKey: this.createP2PKHScript(output.address),
        address: output.address,
      })),
      locktime: 0,
    };
    
    // Add change output if necessary
    const change = totalInput - totalOutput - fee;
    if (change > 0) {
      const changeAddress = this.getAddresses()[0]; // Use first address for change
      transaction.outputs.push({
        value: change,
        scriptPubKey: this.createP2PKHScript(changeAddress.address),
        address: changeAddress.address,
      });
    }
    
    return transaction;
  }

  /**
   * Create P2PKH script
   */
  private createP2PKHScript(address: string): string {
    const hash160 = getHash160FromAddress(address);
    const script = Buffer.concat([
      Buffer.from([0x76]), // OP_DUP
      Buffer.from([0xa9]), // OP_HASH160
      Buffer.from([0x14]), // Push 20 bytes
      hash160,
      Buffer.from([0x88]), // OP_EQUALVERIFY
      Buffer.from([0xac]), // OP_CHECKSIG
    ]);
    return script.toString('hex');
  }

  /**
   * Get wallet info
   */
  getInfo(): {
    version: number;
    network: string;
    keyCount: number;
    addressCount: number;
    watchOnlyCount: number;
  } {
    const watchOnlyCount = this.data.addresses.filter(a => a.watchOnly).length;
    
    return {
      version: this.data.version,
      network: this.data.settings.network,
      keyCount: this.data.keys.length,
      addressCount: this.data.addresses.length,
      watchOnlyCount,
    };
  }
}
