import * as path from 'path';
import * as fs from 'fs';
import { Blockchain } from '../blockchain/blockchain';
import { createGenesisBlock, validateBlockStructure } from '../blockchain/block';

describe('Blockchain', () => {
  const testDataDir = path.join(__dirname, 'test-data');

  beforeEach(() => {
    // Clean up test data
    if (fs.existsSync(testDataDir)) {
      fs.rmSync(testDataDir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    // Clean up test data
    if (fs.existsSync(testDataDir)) {
      fs.rmSync(testDataDir, { recursive: true, force: true });
    }
  });

  test('Initialize blockchain with genesis block', () => {
    const blockchain = new Blockchain({
      dataDir: testDataDir,
      network: 'testnet',
    });

    expect(blockchain.getHeight()).toBe(0);
    expect(blockchain.getBestBlock()).toBeDefined();
    expect(blockchain.getBestBlockHash()).toBeDefined();
  });

  test('Genesis block is valid', () => {
    const genesis = createGenesisBlock();
    const validation = validateBlockStructure(genesis);

    expect(validation.valid).toBe(true);
    expect(genesis.transactions).toHaveLength(1);
    expect(genesis.height).toBe(0);
    expect(genesis.header.previousBlockHash).toBe('0'.repeat(64));
  });

  test('Get blockchain statistics', () => {
    const blockchain = new Blockchain({
      dataDir: testDataDir,
      network: 'testnet',
    });

    const stats = blockchain.getStats();

    expect(stats.height).toBe(0);
    expect(stats.blocks).toBe(1);
    expect(stats.transactions).toBeGreaterThan(0);
    expect(stats.utxos).toBeGreaterThan(0);
    expect(stats.difficulty).toBeGreaterThan(0);
  });

  test('Get chain state', () => {
    const blockchain = new Blockchain({
      dataDir: testDataDir,
      network: 'testnet',
    });

    const chainState = blockchain.getChainState();

    expect(chainState.height).toBe(0);
    expect(chainState.bestBlockHash).toBeDefined();
    expect(chainState.totalWork).toBeDefined();
    expect(chainState.difficulty).toBeGreaterThan(0);
  });

  test('Get UTXOs', () => {
    const blockchain = new Blockchain({
      dataDir: testDataDir,
      network: 'testnet',
    });

    const utxos = blockchain.getAllUTXOs();

    expect(utxos.length).toBeGreaterThan(0);
    expect(utxos[0]).toHaveProperty('txid');
    expect(utxos[0]).toHaveProperty('vout');
    expect(utxos[0]).toHaveProperty('value');
    expect(utxos[0]).toHaveProperty('scriptPubKey');
  });
});
