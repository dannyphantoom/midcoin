import { Transaction, TransactionInput, TransactionOutput, UTXO } from '../types';
import { sha256d, bufferToHex, hexToBuffer, reverseBuffer } from '../crypto/hash';
import { sign, ECCPoint } from '../crypto/secp256k1';
import { serializePublicKey, getPublicKeyFromPrivate } from '../wallet/keys';
import { createP2PKHSigScript, verifyScript } from './script';

// Transaction version
export const TRANSACTION_VERSION = 1;

// Sequence numbers
export const SEQUENCE_FINAL = 0xffffffff;
export const SEQUENCE_LOCKTIME_DISABLE_FLAG = 0x80000000;

// Hash types for signatures
export const SIGHASH_ALL = 0x01;
export const SIGHASH_NONE = 0x02;
export const SIGHASH_SINGLE = 0x03;
export const SIGHASH_ANYONECANPAY = 0x80;

export class TransactionBuilder {
  private inputs: TransactionInput[] = [];
  private outputs: TransactionOutput[] = [];
  private locktime = 0;
  private version = TRANSACTION_VERSION;

  /**
   * Add an input to the transaction
   */
  addInput(txid: string, vout: number, prevOutput: TransactionOutput, sequence = SEQUENCE_FINAL): void {
    this.inputs.push({
      txid,
      vout,
      scriptSig: '',
      sequence,
      prevOutput,
    });
  }

  /**
   * Add an output to the transaction
   */
  addOutput(value: number, scriptPubKey: string, address?: string): void {
    this.outputs.push({
      value,
      scriptPubKey,
      address,
    });
  }

  /**
   * Set locktime
   */
  setLocktime(locktime: number): void {
    this.locktime = locktime;
  }

  /**
   * Build the transaction
   */
  build(): Transaction {
    return {
      version: this.version,
      inputs: [...this.inputs],
      outputs: [...this.outputs],
      locktime: this.locktime,
    };
  }

  /**
   * Sign an input
   */
  sign(inputIndex: number, privateKey: string, hashType = SIGHASH_ALL): void {
    if (inputIndex >= this.inputs.length) {
      throw new Error('Input index out of range');
    }

    const input = this.inputs[inputIndex];
    if (!input.prevOutput) {
      throw new Error('Previous output not available for signing');
    }

    // Create signature hash
    const sigHash = this.getSignatureHash(inputIndex, input.prevOutput.scriptPubKey, hashType);
    
    // Sign the hash
    const privateKeyBigInt = BigInt('0x' + privateKey);
    const signature = sign(sigHash, privateKeyBigInt);
    
    // Encode signature in DER format + hash type
    const derSignature = this.encodeDERSignature(signature.r, signature.s, hashType);
    
    // Get public key
    const publicKey = getPublicKeyFromPrivate(privateKey);
    const publicKeyBuffer = serializePublicKey(publicKey);
    
    // Create script signature
    const scriptSig = createP2PKHSigScript(derSignature, publicKeyBuffer);
    
    this.inputs[inputIndex].scriptSig = scriptSig.toString('hex');
  }

  /**
   * Get signature hash for signing
   */
  private getSignatureHash(inputIndex: number, scriptCode: string, hashType: number): Buffer {
    // Create a copy of the transaction for signing
    const txCopy: Transaction = {
      version: this.version,
      inputs: this.inputs.map((input, index) => ({
        txid: input.txid,
        vout: input.vout,
        scriptSig: index === inputIndex ? scriptCode : '',
        sequence: input.sequence,
      })),
      outputs: [...this.outputs],
      locktime: this.locktime,
    };

    // Handle different hash types
    if ((hashType & 0x1f) === SIGHASH_NONE) {
      txCopy.outputs = [];
      // Set sequence to 0 for all inputs except the one being signed
      txCopy.inputs.forEach((input, index) => {
        if (index !== inputIndex) {
          input.sequence = 0;
        }
      });
    } else if ((hashType & 0x1f) === SIGHASH_SINGLE) {
      if (inputIndex >= txCopy.outputs.length) {
        throw new Error('Input index exceeds output count for SIGHASH_SINGLE');
      }
      // Keep only the output at the same index
      txCopy.outputs = txCopy.outputs.slice(0, inputIndex + 1);
      // Blank all outputs except the one being signed
      for (let i = 0; i < inputIndex; i++) {
        txCopy.outputs[i] = {
          value: -1,
          scriptPubKey: '',
        };
      }
      // Set sequence to 0 for all inputs except the one being signed
      txCopy.inputs.forEach((input, index) => {
        if (index !== inputIndex) {
          input.sequence = 0;
        }
      });
    }

    if (hashType & SIGHASH_ANYONECANPAY) {
      // Keep only the input being signed
      txCopy.inputs = [txCopy.inputs[inputIndex]];
    }

    // Serialize transaction
    const serialized = this.serializeForSigning(txCopy);
    
    // Append hash type
    const hashTypeBuffer = Buffer.alloc(4);
    hashTypeBuffer.writeUInt32LE(hashType, 0);
    
    const toHash = Buffer.concat([serialized, hashTypeBuffer]);
    
    // Double SHA256
    return sha256d(toHash);
  }

  /**
   * Serialize transaction for signing
   */
  private serializeForSigning(tx: Transaction): Buffer {
    const buffers: Buffer[] = [];

    // Version
    const versionBuffer = Buffer.alloc(4);
    versionBuffer.writeUInt32LE(tx.version, 0);
    buffers.push(versionBuffer);

    // Input count
    buffers.push(this.encodeVarInt(tx.inputs.length));

    // Inputs
    for (const input of tx.inputs) {
      // Previous output hash (reversed)
      const txidBuffer = reverseBuffer(hexToBuffer(input.txid));
      buffers.push(txidBuffer);

      // Previous output index
      const voutBuffer = Buffer.alloc(4);
      voutBuffer.writeUInt32LE(input.vout, 0);
      buffers.push(voutBuffer);

      // Script signature
      const scriptSigBuffer = hexToBuffer(input.scriptSig);
      buffers.push(this.encodeVarInt(scriptSigBuffer.length));
      buffers.push(scriptSigBuffer);

      // Sequence
      const sequenceBuffer = Buffer.alloc(4);
      sequenceBuffer.writeUInt32LE(input.sequence, 0);
      buffers.push(sequenceBuffer);
    }

    // Output count
    buffers.push(this.encodeVarInt(tx.outputs.length));

    // Outputs
    for (const output of tx.outputs) {
      // Value
      const valueBuffer = Buffer.alloc(8);
      valueBuffer.writeBigUInt64LE(BigInt(output.value), 0);
      buffers.push(valueBuffer);

      // Script public key
      const scriptPubKeyBuffer = hexToBuffer(output.scriptPubKey);
      buffers.push(this.encodeVarInt(scriptPubKeyBuffer.length));
      buffers.push(scriptPubKeyBuffer);
    }

    // Locktime
    const locktimeBuffer = Buffer.alloc(4);
    locktimeBuffer.writeUInt32LE(tx.locktime, 0);
    buffers.push(locktimeBuffer);

    return Buffer.concat(buffers);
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
   * Encode signature in DER format
   */
  private encodeDERSignature(r: bigint, s: bigint, hashType: number): Buffer {
    const rBuffer = this.encodeBigIntDER(r);
    const sBuffer = this.encodeBigIntDER(s);

    const der = Buffer.concat([
      Buffer.from([0x30]), // DER sequence tag
      Buffer.from([4 + rBuffer.length + sBuffer.length]), // Total length
      Buffer.from([0x02]), // DER integer tag for r
      Buffer.from([rBuffer.length]),
      rBuffer,
      Buffer.from([0x02]), // DER integer tag for s
      Buffer.from([sBuffer.length]),
      sBuffer,
      Buffer.from([hashType]), // Hash type
    ]);

    return der;
  }

  /**
   * Encode bigint in DER format
   */
  private encodeBigIntDER(value: bigint): Buffer {
    let hex = value.toString(16);
    if (hex.length % 2 !== 0) {
      hex = '0' + hex;
    }

    let buffer = Buffer.from(hex, 'hex');

    // Add leading zero if high bit is set (to keep it positive)
    if (buffer[0] & 0x80) {
      buffer = Buffer.concat([Buffer.from([0x00]), buffer]);
    }

    return buffer;
  }
}

/**
 * Serialize a complete transaction
 */
export function serializeTransaction(tx: Transaction): Buffer {
  const builder = new TransactionBuilder();
  
  // Build from existing transaction
  tx.inputs.forEach(input => {
    builder.addInput(input.txid, input.vout, input.prevOutput!, input.sequence);
  });
  
  tx.outputs.forEach(output => {
    builder.addOutput(output.value, output.scriptPubKey, output.address);
  });
  
  builder.setLocktime(tx.locktime);
  
  // Set script signatures
  tx.inputs.forEach((input, index) => {
    if (input.scriptSig) {
      (builder as any).inputs[index].scriptSig = input.scriptSig;
    }
  });
  
  return (builder as any).serializeForSigning(tx);
}

/**
 * Calculate transaction ID
 */
export function calculateTransactionId(tx: Transaction): string {
  const serialized = serializeTransaction(tx);
  const hash = sha256d(serialized);
  return bufferToHex(reverseBuffer(hash));
}

/**
 * Calculate transaction size
 */
export function calculateTransactionSize(tx: Transaction): number {
  const serialized = serializeTransaction(tx);
  return serialized.length;
}

/**
 * Verify transaction signature
 */
export function verifyTransactionSignature(tx: Transaction, inputIndex: number): boolean {
  if (inputIndex >= tx.inputs.length) {
    return false;
  }

  const input = tx.inputs[inputIndex];
  if (!input.prevOutput || !input.scriptSig) {
    return false;
  }

  const scriptSig = hexToBuffer(input.scriptSig);
  const scriptPubKey = hexToBuffer(input.prevOutput.scriptPubKey);

  return verifyScript(scriptSig, scriptPubKey);
}

/**
 * Verify all transaction signatures
 */
export function verifyTransaction(tx: Transaction): boolean {
  for (let i = 0; i < tx.inputs.length; i++) {
    if (!verifyTransactionSignature(tx, i)) {
      return false;
    }
  }
  return true;
}

/**
 * Calculate transaction fee
 */
export function calculateTransactionFee(tx: Transaction): number {
  const totalInput = tx.inputs.reduce((sum, input) => 
    sum + (input.prevOutput?.value || 0), 0);
  const totalOutput = tx.outputs.reduce((sum, output) => 
    sum + output.value, 0);
  
  return totalInput - totalOutput;
}

/**
 * Check if transaction is coinbase
 */
export function isCoinbaseTransaction(tx: Transaction): boolean {
  return tx.inputs.length === 1 && 
         tx.inputs[0].txid === '0'.repeat(64) && 
         tx.inputs[0].vout === 0xffffffff;
}

/**
 * Create coinbase transaction
 */
export function createCoinbaseTransaction(
  blockHeight: number, 
  reward: number, 
  minerAddress: string,
  scriptPubKey: string
): Transaction {
  // Create coinbase input with block height in scriptSig
  const heightBuffer = Buffer.alloc(4);
  heightBuffer.writeUInt32LE(blockHeight, 0);
  
  const coinbaseInput: TransactionInput = {
    txid: '0'.repeat(64),
    vout: 0xffffffff,
    scriptSig: heightBuffer.toString('hex'),
    sequence: SEQUENCE_FINAL,
  };

  const coinbaseOutput: TransactionOutput = {
    value: reward,
    scriptPubKey,
    address: minerAddress,
  };

  const transaction: Transaction = {
    version: TRANSACTION_VERSION,
    inputs: [coinbaseInput],
    outputs: [coinbaseOutput],
    locktime: 0,
  };

  // Calculate transaction ID
  transaction.txid = calculateTransactionId(transaction);
  transaction.size = calculateTransactionSize(transaction);

  return transaction;
}
