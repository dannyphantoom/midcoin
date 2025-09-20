#!/usr/bin/env ts-node

import * as path from 'path';
import { Blockchain } from '../blockchain/blockchain';
import { mineBlocks } from '../mining/miner';
import { generateNewPrivateKey, createP2PKHAddress } from '../wallet/keys';

const args = process.argv.slice(2);
const blockCount = parseInt(args[0]) || 1;
const dataDir = path.join(process.cwd(), 'data');

async function main(): Promise<void> {
  console.log('MidCoin Mining Script');
  console.log(`Mining ${blockCount} block(s)...`);

  // Initialize blockchain
  const blockchain = new Blockchain({
    dataDir: path.join(dataDir, 'blockchain'),
    network: 'testnet',
  });

  console.log(`Current blockchain height: ${blockchain.getHeight()}`);

  // Generate mining address
  const privateKey = generateNewPrivateKey();
  const address = createP2PKHAddress(privateKey.publicKey, 'testnet');

  console.log(`Mining to address: ${address.address}`);

  // Create P2PKH script for mining rewards
  const scriptPubKey = '76a914' + address.hash160 + '88ac';

  const miningOptions = {
    minerAddress: address.address,
    minerScriptPubKey: scriptPubKey,
    maxIterations: 1000000,
    logInterval: 100000,
  };

  const startTime = Date.now();

  try {
    const minedBlocks = await mineBlocks(blockchain, miningOptions, blockCount);
    
    const endTime = Date.now();
    const duration = (endTime - startTime) / 1000;

    console.log('\n=== Mining Complete ===');
    console.log(`Blocks mined: ${minedBlocks.length}`);
    console.log(`Time taken: ${duration.toFixed(2)} seconds`);
    console.log(`New blockchain height: ${blockchain.getHeight()}`);

    // Show mined blocks
    minedBlocks.forEach((block, index) => {
      console.log(`\nBlock ${index + 1}:`);
      console.log(`  Hash: ${block.header.hash}`);
      console.log(`  Height: ${block.height}`);
      console.log(`  Nonce: ${block.header.nonce}`);
      console.log(`  Transactions: ${block.transactions.length}`);
      
      if (block.transactions.length > 0) {
        const coinbase = block.transactions[0];
        const reward = coinbase.outputs[0].value;
        console.log(`  Reward: ${reward / 100000000} MID`);
      }
    });

    // Show blockchain stats
    const stats = blockchain.getStats();
    console.log('\n=== Blockchain Stats ===');
    console.log(`Height: ${stats.height}`);
    console.log(`Total Blocks: ${stats.blocks}`);
    console.log(`Total Transactions: ${stats.transactions}`);
    console.log(`UTXOs: ${stats.utxos}`);
    console.log(`Difficulty: ${stats.difficulty.toFixed(2)}`);

  } catch (error) {
    console.error('Mining failed:', error);
    process.exit(1);
  }
}

main().catch(console.error);
