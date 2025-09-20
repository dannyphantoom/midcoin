# MidCoin - Bitcoin Recreation from Scratch

A complete Bitcoin recreation implemented in TypeScript, featuring all core components of the Bitcoin protocol including cryptography, blockchain, mining, networking, and a web interface.

## 🎯 Project Overview

MidCoin is a technically accurate recreation of Bitcoin that implements:

- **Cryptographic Primitives**: SHA256, RIPEMD160, ECDSA, Base58 encoding
- **Wallet System**: Key generation, address creation, transaction signing
- **Transaction System**: Inputs, outputs, scripts, digital signatures
- **Blockchain**: Block validation, merkle trees, UTXO management
- **Mining**: Proof-of-work, difficulty adjustment, block creation
- **Networking**: P2P protocol, message handling, peer discovery
- **Full Node**: Mempool, consensus rules, blockchain synchronization
- **Web Interface**: Lightweight frontend for wallet operations

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ 
- TypeScript
- npm or yarn

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd midcoin

# Install dependencies
npm install

# Build the project
npm run build
```

### Running the Node

```bash
# Start a basic node with web interface
npm run start:node

# Start with mining enabled (requires mining address)
npm run start:node -- --mining --miningaddress <your-address>

# Start with custom configuration
npm run start:node -- --network testnet --p2pport 8333 --webport 3000
```

The web interface will be available at `http://localhost:3000`

### Mining Blocks

```bash
# Mine a single block
npm run mine

# Mine multiple blocks
npm run mine 5
```

### Wallet Operations

```bash
# Create a new wallet
npm run wallet create

# Show wallet info
npm run wallet info

# Generate new address
npm run wallet newaddress "My Address"

# List all addresses
npm run wallet addresses

# Export private key
npm run wallet export <address>

# Import private key
npm run wallet import <wif> "Imported Key"
```

## 🏗️ Architecture

### Core Components

#### 1. Cryptographic Layer (`src/crypto/`)
- **hash.ts**: SHA256, RIPEMD160, merkle tree computation
- **secp256k1.ts**: Elliptic curve cryptography, digital signatures
- **base58.ts**: Base58 and Base58Check encoding

#### 2. Wallet System (`src/wallet/`)
- **keys.ts**: Key generation, address creation, WIF import/export
- **wallet.ts**: Wallet management, transaction creation

#### 3. Transaction System (`src/transaction/`)
- **script.ts**: Bitcoin Script interpreter, standard scripts
- **transaction.ts**: Transaction creation, signing, verification

#### 4. Blockchain (`src/blockchain/`)
- **block.ts**: Block structure, validation, proof-of-work
- **blockchain.ts**: Chain management, UTXO tracking, consensus

#### 5. Mining (`src/mining/`)
- **miner.ts**: Proof-of-work mining, difficulty adjustment

#### 6. Networking (`src/network/`)
- **protocol.ts**: Bitcoin P2P protocol implementation
- **p2p.ts**: Peer-to-peer networking, message handling

#### 7. Node (`src/node/`)
- **mempool.ts**: Unconfirmed transaction management
- **node.ts**: Full node implementation
- **index.ts**: Node entry point

#### 8. Web Interface (`src/web/`)
- **server.ts**: REST API server
- **public/index.html**: Web frontend

## 🔧 Technical Features

### Cryptography
- **secp256k1**: Complete elliptic curve implementation
- **ECDSA**: Digital signature creation and verification
- **Hash Functions**: SHA256, RIPEMD160, double SHA256
- **Address Generation**: P2PKH and P2SH address support

### Blockchain
- **Genesis Block**: Hardcoded genesis block with proper structure
- **Block Validation**: Full block and transaction validation
- **Merkle Trees**: Transaction hash tree computation
- **UTXO Model**: Unspent transaction output tracking
- **Difficulty Adjustment**: Retargeting every 2016 blocks

### Mining
- **Proof-of-Work**: SHA256 double hashing
- **Difficulty Target**: Configurable mining difficulty
- **Block Rewards**: Halving mechanism implementation
- **Coinbase Transactions**: Proper mining reward structure

### Networking
- **P2P Protocol**: Bitcoin-compatible message format
- **Peer Discovery**: Seed node connections
- **Message Handling**: Version, ping/pong, inventory, blocks
- **Sync Protocol**: Basic blockchain synchronization

### Wallet
- **HD Keys**: Hierarchical deterministic key generation
- **Multiple Addresses**: Support for multiple wallet addresses
- **Transaction Creation**: UTXO selection and transaction building
- **Import/Export**: WIF private key support

## 📊 Web Interface Features

The web interface provides:

- **Real-time Node Status**: Connection count, sync status, block height
- **Blockchain Explorer**: Block and transaction details
- **Wallet Operations**: Send/receive transactions, address management
- **Network Statistics**: Peer connections, mempool status
- **Mining Information**: Difficulty, hashrate, block rewards

## 🧪 Testing

```bash
# Run unit tests
npm test

# Run with coverage
npm run test:coverage

# Run specific test file
npm test -- transaction.test.ts
```

## 📈 Network Statistics

Monitor your node's performance:

- **Block Height**: Current blockchain height
- **Peer Connections**: Active P2P connections
- **Mempool Size**: Unconfirmed transactions
- **Mining Status**: Mining activity and difficulty
- **UTXO Set**: Unspent transaction outputs

## 🔐 Security Considerations

This is an educational implementation. For production use:

- Implement proper key storage encryption
- Add comprehensive input validation
- Implement rate limiting and DoS protection
- Add proper error handling and logging
- Use secure random number generation

## 📚 Educational Value

This project demonstrates:

- **Cryptographic Principles**: How Bitcoin's cryptography works
- **Blockchain Mechanics**: Block creation, validation, and linking
- **Consensus Mechanisms**: Proof-of-work and difficulty adjustment
- **Network Protocols**: P2P communication and message handling
- **Transaction Processing**: UTXO model and transaction validation
- **Mining Process**: How miners create and validate blocks

## 🛠️ Configuration Options

### Node Configuration

```bash
--datadir <path>          # Data directory
--network <type>          # mainnet, testnet, regtest
--p2pport <port>         # P2P network port
--webport <port>         # Web interface port
--maxconnections <num>   # Maximum peer connections
--mining                 # Enable mining
--miningaddress <addr>   # Mining reward address
--addnode <host:port>    # Add seed node
```

### Network Types

- **mainnet**: Bitcoin main network (not recommended for testing)
- **testnet**: Bitcoin test network
- **regtest**: Regression test mode (local testing)

## 🚧 Limitations

Current limitations of this implementation:

- Simplified P2P sync protocol
- Basic mining difficulty adjustment
- Limited script opcodes supported
- No SegWit support
- No BIP-32 HD wallet implementation
- Basic mempool management
- No GUI wallet interface

## 🤝 Contributing

This is an educational project. Contributions are welcome:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## 📄 License

MIT License - See LICENSE file for details

## 🙏 Acknowledgments

- Bitcoin Core developers for the original implementation
- Satoshi Nakamoto for the Bitcoin whitepaper
- The Bitcoin community for documentation and resources

---

**Disclaimer**: This is an educational recreation of Bitcoin. Do not use for real cryptocurrency operations.
