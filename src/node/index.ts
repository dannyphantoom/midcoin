#!/usr/bin/env ts-node

import * as path from 'path';
import { MidCoinNode } from './node';
import { WebServer } from '../web/server';

const args = process.argv.slice(2);

// Parse command line arguments
const config = {
  dataDir: path.join(process.cwd(), 'data'),
  network: 'testnet' as const,
  p2pPort: 8333,
  rpcPort: 8332,
  webPort: 3000,
  maxConnections: 8,
  mining: false,
  miningAddress: '',
  wallet: true,
  seedNodes: [] as string[],
};

// Parse arguments
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  
  switch (arg) {
    case '--datadir':
      config.dataDir = args[++i];
      break;
    case '--network':
      config.network = args[++i] as 'mainnet' | 'testnet' | 'regtest';
      break;
    case '--p2pport':
      config.p2pPort = parseInt(args[++i]);
      break;
    case '--webport':
      config.webPort = parseInt(args[++i]);
      break;
    case '--mining':
      config.mining = true;
      break;
    case '--miningaddress':
      config.miningAddress = args[++i];
      break;
    case '--maxconnections':
      config.maxConnections = parseInt(args[++i]);
      break;
    case '--addnode':
      config.seedNodes.push(args[++i]);
      break;
    case '--help':
      printUsage();
      process.exit(0);
      break;
  }
}

async function main(): Promise<void> {
  console.log('🚀 Starting MidCoin Node...');
  console.log('================================');
  console.log(`Network: ${config.network}`);
  console.log(`Data Directory: ${config.dataDir}`);
  console.log(`P2P Port: ${config.p2pPort}`);
  console.log(`Web Interface: http://localhost:${config.webPort}`);
  console.log(`Mining: ${config.mining ? 'Enabled' : 'Disabled'}`);
  console.log('================================\n');

  try {
    // Create and start the node
    const node = new MidCoinNode({
      dataDir: config.dataDir,
      network: config.network,
      p2pPort: config.p2pPort,
      rpcPort: config.rpcPort,
      maxConnections: config.maxConnections,
      mining: config.mining,
      miningAddress: config.miningAddress,
      seedNodes: config.seedNodes,
      wallet: config.wallet,
    });

    // Setup graceful shutdown
    process.on('SIGINT', async () => {
      console.log('\n🛑 Shutting down MidCoin Node...');
      try {
        await node.stop();
        process.exit(0);
      } catch (error) {
        console.error('Error during shutdown:', error);
        process.exit(1);
      }
    });

    // Start the node
    await node.start();

    // Start web server
    const webServer = new WebServer({
      port: config.webPort,
      node,
    });

    await webServer.start();

    // Log status
    setInterval(() => {
      const status = node.getStatus();
      const stats = node.getStats();
      
      console.log(`\n📊 Node Status (${new Date().toLocaleTimeString()})`);
      console.log(`Height: ${status.height} | Connections: ${status.connections} | Mempool: ${status.mempoolSize}`);
      
      if (stats.mining) {
        console.log(`⛏️  Mining: ${stats.mining.mining ? 'Active' : 'Inactive'} | Difficulty: ${stats.mining.difficulty.toFixed(2)}`);
      }
    }, 30000); // Every 30 seconds

    console.log('\n✅ MidCoin Node started successfully!');
    console.log(`🌐 Web interface available at: http://localhost:${config.webPort}`);
    console.log('Press Ctrl+C to stop the node\n');

  } catch (error) {
    console.error('❌ Failed to start MidCoin Node:', error);
    process.exit(1);
  }
}

function printUsage(): void {
  console.log('MidCoin Node - Bitcoin Recreation');
  console.log('');
  console.log('Usage: node-index [options]');
  console.log('');
  console.log('Options:');
  console.log('  --datadir <path>          Data directory (default: ./data)');
  console.log('  --network <network>       Network type: mainnet, testnet, regtest (default: testnet)');
  console.log('  --p2pport <port>          P2P network port (default: 8333)');
  console.log('  --webport <port>          Web interface port (default: 3000)');
  console.log('  --maxconnections <num>    Maximum peer connections (default: 8)');
  console.log('  --mining                  Enable mining');
  console.log('  --miningaddress <addr>    Mining reward address (required if mining)');
  console.log('  --addnode <host:port>     Add seed node');
  console.log('  --help                    Show this help message');
  console.log('');
  console.log('Examples:');
  console.log('  node-index --mining --miningaddress mn1XYZ...');
  console.log('  node-index --network regtest --p2pport 18444');
  console.log('  node-index --addnode 192.168.1.100:8333');
}

// Handle unhandled rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

main().catch(console.error);
