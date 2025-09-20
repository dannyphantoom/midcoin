import { hash160, sha256, bufferToHex, hexToBuffer } from '../crypto/hash';
import { verify, ECCPoint } from '../crypto/secp256k1';
import { parsePublicKey } from '../wallet/keys';

// Script opcodes (Bitcoin Script)
export const OP_CODES = {
  // Constants
  OP_0: 0x00,
  OP_FALSE: 0x00,
  OP_PUSHDATA1: 0x4c,
  OP_PUSHDATA2: 0x4d,
  OP_PUSHDATA4: 0x4e,
  OP_1NEGATE: 0x4f,
  OP_1: 0x51,
  OP_TRUE: 0x51,
  OP_2: 0x52,
  OP_3: 0x53,
  OP_4: 0x54,
  OP_5: 0x55,
  OP_6: 0x56,
  OP_7: 0x57,
  OP_8: 0x58,
  OP_9: 0x59,
  OP_10: 0x5a,
  OP_11: 0x5b,
  OP_12: 0x5c,
  OP_13: 0x5d,
  OP_14: 0x5e,
  OP_15: 0x5f,
  OP_16: 0x60,

  // Flow control
  OP_NOP: 0x61,
  OP_IF: 0x63,
  OP_NOTIF: 0x64,
  OP_ELSE: 0x67,
  OP_ENDIF: 0x68,
  OP_VERIFY: 0x69,
  OP_RETURN: 0x6a,

  // Stack
  OP_TOALTSTACK: 0x6b,
  OP_FROMALTSTACK: 0x6c,
  OP_IFDUP: 0x73,
  OP_DEPTH: 0x74,
  OP_DROP: 0x75,
  OP_DUP: 0x76,
  OP_NIP: 0x77,
  OP_OVER: 0x78,
  OP_PICK: 0x79,
  OP_ROLL: 0x7a,
  OP_ROT: 0x7b,
  OP_SWAP: 0x7c,
  OP_TUCK: 0x7d,
  OP_2DROP: 0x6d,
  OP_2DUP: 0x6e,
  OP_3DUP: 0x6f,
  OP_2OVER: 0x70,
  OP_2ROT: 0x71,
  OP_2SWAP: 0x72,

  // Splice
  OP_SIZE: 0x82,

  // Bitwise logic
  OP_EQUAL: 0x87,
  OP_EQUALVERIFY: 0x88,

  // Arithmetic
  OP_1ADD: 0x8b,
  OP_1SUB: 0x8c,
  OP_NEGATE: 0x8f,
  OP_ABS: 0x90,
  OP_NOT: 0x91,
  OP_0NOTEQUAL: 0x92,
  OP_ADD: 0x93,
  OP_SUB: 0x94,
  OP_BOOLAND: 0x9a,
  OP_BOOLOR: 0x9b,
  OP_NUMEQUAL: 0x9c,
  OP_NUMEQUALVERIFY: 0x9d,
  OP_NUMNOTEQUAL: 0x9e,
  OP_LESSTHAN: 0x9f,
  OP_GREATERTHAN: 0xa0,
  OP_LESSTHANOREQUAL: 0xa1,
  OP_GREATERTHANOREQUAL: 0xa2,
  OP_MIN: 0xa3,
  OP_MAX: 0xa4,
  OP_WITHIN: 0xa5,

  // Crypto
  OP_RIPEMD160: 0xa6,
  OP_SHA1: 0xa7,
  OP_SHA256: 0xa8,
  OP_HASH160: 0xa9,
  OP_HASH256: 0xaa,
  OP_CODESEPARATOR: 0xab,
  OP_CHECKSIG: 0xac,
  OP_CHECKSIGVERIFY: 0xad,
  OP_CHECKMULTISIG: 0xae,
  OP_CHECKMULTISIGVERIFY: 0xaf,

  // Expansion
  OP_NOP1: 0xb0,
  OP_CHECKLOCKTIMEVERIFY: 0xb1,
  OP_CHECKSEQUENCEVERIFY: 0xb2,
  OP_NOP4: 0xb3,
  OP_NOP5: 0xb4,
  OP_NOP6: 0xb5,
  OP_NOP7: 0xb6,
  OP_NOP8: 0xb7,
  OP_NOP9: 0xb8,
  OP_NOP10: 0xb9,

  // Invalid opcodes
  OP_INVALIDOPCODE: 0xff,
} as const;

export class ScriptStack {
  private stack: Buffer[] = [];
  private altStack: Buffer[] = [];

  push(data: Buffer): void {
    this.stack.push(data);
  }

  pop(): Buffer | undefined {
    return this.stack.pop();
  }

  top(): Buffer | undefined {
    return this.stack[this.stack.length - 1];
  }

  size(): number {
    return this.stack.length;
  }

  isEmpty(): boolean {
    return this.stack.length === 0;
  }

  clear(): void {
    this.stack = [];
    this.altStack = [];
  }

  toAltStack(): void {
    const item = this.pop();
    if (item) {
      this.altStack.push(item);
    }
  }

  fromAltStack(): void {
    const item = this.altStack.pop();
    if (item) {
      this.push(item);
    }
  }

  dup(): void {
    const top = this.top();
    if (top) {
      this.push(Buffer.from(top));
    }
  }

  drop(): void {
    this.pop();
  }

  swap(): void {
    if (this.stack.length >= 2) {
      const a = this.pop()!;
      const b = this.pop()!;
      this.push(a);
      this.push(b);
    }
  }

  getStack(): Buffer[] {
    return [...this.stack];
  }
}

export class ScriptInterpreter {
  private stack: ScriptStack;
  private altStack: Buffer[] = [];
  private opCount = 0;
  private maxOps = 201;

  constructor() {
    this.stack = new ScriptStack();
  }

  /**
   * Execute a script
   */
  execute(script: Buffer, signature?: Buffer, publicKey?: Buffer): boolean {
    this.stack.clear();
    this.opCount = 0;

    // Add signature and public key to stack if provided (for scriptSig)
    if (signature) this.stack.push(signature);
    if (publicKey) this.stack.push(publicKey);

    let pc = 0;
    const scriptData = script;

    while (pc < scriptData.length) {
      if (this.opCount > this.maxOps) {
        return false; // Too many operations
      }

      const opcode = scriptData[pc];
      pc++;

      // Handle data pushes
      if (opcode >= 1 && opcode <= 75) {
        // Push N bytes
        if (pc + opcode > scriptData.length) {
          return false; // Not enough data
        }
        const data = scriptData.slice(pc, pc + opcode);
        this.stack.push(data);
        pc += opcode;
        continue;
      }

      // Handle opcodes
      if (!this.executeOpcode(opcode)) {
        return false;
      }

      this.opCount++;
    }

    // Script succeeds if stack is not empty and top item is true
    return !this.stack.isEmpty() && this.isTrue(this.stack.top()!);
  }

  private executeOpcode(opcode: number): boolean {
    switch (opcode) {
      case OP_CODES.OP_0:
      case OP_CODES.OP_FALSE:
        this.stack.push(Buffer.alloc(0));
        break;

      case OP_CODES.OP_1:
      case OP_CODES.OP_TRUE:
        this.stack.push(Buffer.from([0x01]));
        break;

      case OP_CODES.OP_DUP:
        this.stack.dup();
        break;

      case OP_CODES.OP_DROP:
        this.stack.drop();
        break;

      case OP_CODES.OP_SWAP:
        this.stack.swap();
        break;

      case OP_CODES.OP_HASH160:
        {
          const data = this.stack.pop();
          if (!data) return false;
          const hashed = hash160(data);
          this.stack.push(hashed);
        }
        break;

      case OP_CODES.OP_EQUAL:
        {
          const b = this.stack.pop();
          const a = this.stack.pop();
          if (!a || !b) return false;
          const equal = a.equals(b);
          this.stack.push(Buffer.from([equal ? 0x01 : 0x00]));
        }
        break;

      case OP_CODES.OP_EQUALVERIFY:
        {
          const b = this.stack.pop();
          const a = this.stack.pop();
          if (!a || !b) return false;
          return a.equals(b);
        }

      case OP_CODES.OP_CHECKSIG:
        return this.opCheckSig();

      case OP_CODES.OP_CHECKSIGVERIFY:
        return this.opCheckSig();

      case OP_CODES.OP_VERIFY:
        {
          const value = this.stack.pop();
          if (!value) return false;
          return this.isTrue(value);
        }

      case OP_CODES.OP_RETURN:
        return false; // Always fails

      case OP_CODES.OP_NOP:
        break; // Do nothing

      default:
        // Unknown opcode
        return false;
    }

    return true;
  }

  private opCheckSig(): boolean {
    const publicKeyBuffer = this.stack.pop();
    const signatureBuffer = this.stack.pop();

    if (!publicKeyBuffer || !signatureBuffer) {
      this.stack.push(Buffer.from([0x00])); // False
      return true;
    }

    try {
      // Parse signature (simplified - in real Bitcoin, this includes hash type)
      if (signatureBuffer.length < 8) {
        this.stack.push(Buffer.from([0x00]));
        return true;
      }

      // Extract r and s from DER encoded signature (simplified)
      const r = BigInt('0x' + signatureBuffer.slice(0, 32).toString('hex'));
      const s = BigInt('0x' + signatureBuffer.slice(32, 64).toString('hex'));
      const messageHash = signatureBuffer.slice(64); // Simplified

      // Parse public key
      const publicKey = parsePublicKey(publicKeyBuffer);
      const pubKeyPoint = new ECCPoint(
        BigInt('0x' + publicKey.x),
        BigInt('0x' + publicKey.y)
      );

      // Verify signature
      const isValid = verify(messageHash, { r, s }, pubKeyPoint);
      this.stack.push(Buffer.from([isValid ? 0x01 : 0x00]));

      return true;
    } catch {
      this.stack.push(Buffer.from([0x00])); // False on error
      return true;
    }
  }

  private isTrue(buffer: Buffer): boolean {
    if (buffer.length === 0) return false;
    
    // Check if all bytes are zero
    for (let i = 0; i < buffer.length; i++) {
      if (buffer[i] !== 0x00) {
        // Special case: negative zero is false
        if (i === buffer.length - 1 && buffer[i] === 0x80) {
          return false;
        }
        return true;
      }
    }
    
    return false;
  }
}

/**
 * Create a P2PKH (Pay-to-Public-Key-Hash) script
 */
export function createP2PKHScript(hash160: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from([OP_CODES.OP_DUP]),
    Buffer.from([OP_CODES.OP_HASH160]),
    Buffer.from([0x14]), // Push 20 bytes
    hash160,
    Buffer.from([OP_CODES.OP_EQUALVERIFY]),
    Buffer.from([OP_CODES.OP_CHECKSIG]),
  ]);
}

/**
 * Create a P2SH (Pay-to-Script-Hash) script
 */
export function createP2SHScript(hash160: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from([OP_CODES.OP_HASH160]),
    Buffer.from([0x14]), // Push 20 bytes
    hash160,
    Buffer.from([OP_CODES.OP_EQUAL]),
  ]);
}

/**
 * Create a signature script for P2PKH
 */
export function createP2PKHSigScript(signature: Buffer, publicKey: Buffer): Buffer {
  const sigLength = signature.length;
  const pubKeyLength = publicKey.length;
  
  return Buffer.concat([
    Buffer.from([sigLength]),
    signature,
    Buffer.from([pubKeyLength]),
    publicKey,
  ]);
}

/**
 * Parse script to human readable format
 */
export function parseScript(script: Buffer): string[] {
  const ops: string[] = [];
  let pc = 0;

  while (pc < script.length) {
    const opcode = script[pc];
    pc++;

    if (opcode >= 1 && opcode <= 75) {
      // Data push
      const data = script.slice(pc, pc + opcode);
      ops.push(`PUSH(${data.toString('hex')})`);
      pc += opcode;
    } else {
      // Find opcode name
      const opName = Object.entries(OP_CODES).find(([_, value]) => value === opcode)?.[0];
      ops.push(opName || `UNKNOWN(${opcode.toString(16)})`);
    }
  }

  return ops;
}

/**
 * Verify script execution
 */
export function verifyScript(scriptSig: Buffer, scriptPubKey: Buffer, messageHash?: Buffer): boolean {
  const interpreter = new ScriptInterpreter();
  
  // Execute scriptSig first
  if (!interpreter.execute(scriptSig)) {
    return false;
  }
  
  // Then execute scriptPubKey with the stack from scriptSig
  return interpreter.execute(scriptPubKey);
}
