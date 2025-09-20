import * as net from 'net';
import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import { NetworkProtocol, MESSAGE_COMMANDS, SERVICE_FLAGS, VersionMessage, InvItem } from './protocol';
import { Peer, Block, Transaction, NetworkMessage } from '../types';

export interface P2PNetworkOptions {
  port: number;
  maxConnections: number;
  network: 'mainnet' | 'testnet' | 'regtest';
  userAgent?: string;
  localServices?: number;
  seedNodes?: string[];
}

export interface PeerConnection {
  id: string;
  socket: net.Socket;
  peer: Peer;
  connected: boolean;
  handshakeComplete: boolean;
  lastSeen: number;
  nonce?: bigint;
  version?: VersionMessage;
  buffer: Buffer;
}

export class P2PNetwork extends EventEmitter {
  private options: P2PNetworkOptions;
  private protocol: NetworkProtocol;
  private server: net.Server;
  private connections: Map<string, PeerConnection> = new Map();
  private knownPeers: Map<string, Peer> = new Map();
  private localNonce: bigint;
  private startHeight: number = 0;

  constructor(options: P2PNetworkOptions) {
    super();
    this.options = options;
    this.protocol = new NetworkProtocol(options.network);
    this.localNonce = this.protocol.generateNonce();
    this.server = net.createServer(this.handleIncomingConnection.bind(this));

    // Add seed nodes to known peers
    if (options.seedNodes) {
      for (const seedNode of options.seedNodes) {
        const [host, port] = seedNode.split(':');
        this.addKnownPeer({
          id: crypto.randomUUID(),
          host,
          port: parseInt(port) || 8333,
          version: 0,
          services: SERVICE_FLAGS.NODE_NETWORK,
          lastSeen: 0,
          connected: false,
        });
      }
    }
  }

  /**
   * Start the P2P network
   */
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.listen(this.options.port, (err) => {
        if (err) {
          reject(err);
        } else {
          console.log(`P2P server listening on port ${this.options.port}`);
          this.connectToSeedNodes();
          resolve();
        }
      });
    });
  }

  /**
   * Stop the P2P network
   */
  async stop(): Promise<void> {
    // Close all connections
    for (const connection of this.connections.values()) {
      connection.socket.destroy();
    }
    this.connections.clear();

    // Close server
    return new Promise((resolve) => {
      this.server.close(() => {
        console.log('P2P server stopped');
        resolve();
      });
    });
  }

  /**
   * Connect to a peer
   */
  async connectToPeer(host: string, port: number): Promise<void> {
    const peerId = `${host}:${port}`;
    
    if (this.connections.has(peerId)) {
      throw new Error(`Already connected to ${peerId}`);
    }

    if (this.connections.size >= this.options.maxConnections) {
      throw new Error('Maximum connections reached');
    }

    const socket = new net.Socket();
    const connectionId = crypto.randomUUID();

    const peer: Peer = {
      id: connectionId,
      host,
      port,
      version: 0,
      services: 0,
      lastSeen: Date.now(),
      connected: false,
    };

    const connection: PeerConnection = {
      id: connectionId,
      socket,
      peer,
      connected: false,
      handshakeComplete: false,
      lastSeen: Date.now(),
      buffer: Buffer.alloc(0),
    };

    this.connections.set(peerId, connection);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        socket.destroy();
        this.connections.delete(peerId);
        reject(new Error(`Connection timeout to ${peerId}`));
      }, 10000);

      socket.connect(port, host, () => {
        clearTimeout(timeout);
        connection.connected = true;
        connection.peer.connected = true;
        
        this.setupSocketHandlers(connection);
        this.sendVersionMessage(connection);
        
        console.log(`Connected to peer ${peerId}`);
        this.emit('peer:connected', connection.peer);
        resolve();
      });

      socket.on('error', (err) => {
        clearTimeout(timeout);
        this.connections.delete(peerId);
        reject(err);
      });
    });
  }

  /**
   * Disconnect from a peer
   */
  disconnectPeer(peerId: string): void {
    const connection = Array.from(this.connections.values()).find(conn => 
      conn.id === peerId || `${conn.peer.host}:${conn.peer.port}` === peerId
    );

    if (connection) {
      connection.socket.destroy();
    }
  }

  /**
   * Send message to a peer
   */
  sendToPeer(peerId: string, command: string, payload: Buffer): void {
    const connection = Array.from(this.connections.values()).find(conn => 
      conn.id === peerId || `${conn.peer.host}:${conn.peer.port}` === peerId
    );

    if (connection && connection.connected) {
      const message = this.protocol.createMessage(command, payload);
      connection.socket.write(message);
    } else {
      throw new Error(`Peer not connected: ${peerId}`);
    }
  }

  /**
   * Broadcast message to all peers
   */
  broadcast(command: string, payload: Buffer): void {
    for (const connection of this.connections.values()) {
      if (connection.connected && connection.handshakeComplete) {
        try {
          const message = this.protocol.createMessage(command, payload);
          connection.socket.write(message);
        } catch (error) {
          console.error(`Failed to send to peer ${connection.peer.host}:${connection.peer.port}:`, error);
        }
      }
    }
  }

  /**
   * Request blocks from peers
   */
  requestBlocks(blockHashes: string[]): void {
    const invItems: InvItem[] = blockHashes.map(hash => ({
      type: 2, // MSG_BLOCK
      hash,
    }));

    const payload = this.protocol.createGetDataMessage(invItems);
    this.broadcast(MESSAGE_COMMANDS.GETDATA, payload);
  }

  /**
   * Announce new block
   */
  announceBlock(block: Block): void {
    const invItems: InvItem[] = [{
      type: 2, // MSG_BLOCK
      hash: block.header.hash!,
    }];

    const payload = this.protocol.createInvMessage(invItems);
    this.broadcast(MESSAGE_COMMANDS.INV, payload);
  }

  /**
   * Announce new transaction
   */
  announceTransaction(transaction: Transaction): void {
    const invItems: InvItem[] = [{
      type: 1, // MSG_TX
      hash: transaction.txid!,
    }];

    const payload = this.protocol.createInvMessage(invItems);
    this.broadcast(MESSAGE_COMMANDS.INV, payload);
  }

  /**
   * Get connected peers
   */
  getConnectedPeers(): Peer[] {
    return Array.from(this.connections.values())
      .filter(conn => conn.connected && conn.handshakeComplete)
      .map(conn => conn.peer);
  }

  /**
   * Get network statistics
   */
  getNetworkStats(): {
    connections: number;
    maxConnections: number;
    knownPeers: number;
    port: number;
  } {
    return {
      connections: this.connections.size,
      maxConnections: this.options.maxConnections,
      knownPeers: this.knownPeers.size,
      port: this.options.port,
    };
  }

  /**
   * Set blockchain height
   */
  setStartHeight(height: number): void {
    this.startHeight = height;
  }

  /**
   * Add known peer
   */
  private addKnownPeer(peer: Peer): void {
    const key = `${peer.host}:${peer.port}`;
    this.knownPeers.set(key, peer);
  }

  /**
   * Connect to seed nodes
   */
  private async connectToSeedNodes(): void {
    const seedNodes = this.options.seedNodes || [];
    
    for (const seedNode of seedNodes.slice(0, 3)) { // Connect to first 3 seed nodes
      try {
        const [host, port] = seedNode.split(':');
        await this.connectToPeer(host, parseInt(port) || 8333);
      } catch (error) {
        console.warn(`Failed to connect to seed node ${seedNode}:`, error);
      }
    }
  }

  /**
   * Handle incoming connection
   */
  private handleIncomingConnection(socket: net.Socket): void {
    if (this.connections.size >= this.options.maxConnections) {
      socket.destroy();
      return;
    }

    const connectionId = crypto.randomUUID();
    const remoteAddress = socket.remoteAddress || 'unknown';
    const remotePort = socket.remotePort || 0;

    const peer: Peer = {
      id: connectionId,
      host: remoteAddress,
      port: remotePort,
      version: 0,
      services: 0,
      lastSeen: Date.now(),
      connected: true,
    };

    const connection: PeerConnection = {
      id: connectionId,
      socket,
      peer,
      connected: true,
      handshakeComplete: false,
      lastSeen: Date.now(),
      buffer: Buffer.alloc(0),
    };

    const peerId = `${remoteAddress}:${remotePort}`;
    this.connections.set(peerId, connection);

    this.setupSocketHandlers(connection);
    
    console.log(`Incoming connection from ${peerId}`);
    this.emit('peer:connected', peer);
  }

  /**
   * Setup socket event handlers
   */
  private setupSocketHandlers(connection: PeerConnection): void {
    const socket = connection.socket;
    const peerId = `${connection.peer.host}:${connection.peer.port}`;

    socket.on('data', (data) => {
      this.handleSocketData(connection, data);
    });

    socket.on('close', () => {
      console.log(`Peer disconnected: ${peerId}`);
      connection.connected = false;
      connection.peer.connected = false;
      this.connections.delete(peerId);
      this.emit('peer:disconnected', connection.peer);
    });

    socket.on('error', (error) => {
      console.error(`Socket error for peer ${peerId}:`, error);
      this.connections.delete(peerId);
    });
  }

  /**
   * Handle incoming socket data
   */
  private handleSocketData(connection: PeerConnection, data: Buffer): void {
    connection.buffer = Buffer.concat([connection.buffer, data]);
    connection.lastSeen = Date.now();

    // Try to parse messages from buffer
    while (connection.buffer.length >= 24) { // Minimum message header size
      try {
        const message = this.protocol.parseMessage(connection.buffer);
        
        if (!message) {
          break; // Need more data
        }

        const messageSize = 24 + message.payload.length;
        connection.buffer = connection.buffer.slice(messageSize);

        this.handleMessage(connection, message);
      } catch (error) {
        console.error(`Failed to parse message from ${connection.peer.host}:`, error);
        connection.socket.destroy();
        break;
      }
    }
  }

  /**
   * Handle parsed message
   */
  private handleMessage(connection: PeerConnection, message: NetworkMessage): void {
    connection.lastSeen = Date.now();

    switch (message.command) {
      case MESSAGE_COMMANDS.VERSION:
        this.handleVersionMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.VERACK:
        this.handleVerackMessage(connection);
        break;

      case MESSAGE_COMMANDS.PING:
        this.handlePingMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.PONG:
        this.handlePongMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.INV:
        this.handleInvMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.GETDATA:
        this.handleGetDataMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.BLOCK:
        this.handleBlockMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.TX:
        this.handleTxMessage(connection, message.payload);
        break;

      case MESSAGE_COMMANDS.ADDR:
        this.handleAddrMessage(connection, message.payload);
        break;

      default:
        console.log(`Unhandled message: ${message.command}`);
    }
  }

  /**
   * Send version message
   */
  private sendVersionMessage(connection: PeerConnection): void {
    const payload = this.protocol.createVersionMessage(
      this.options.localServices || SERVICE_FLAGS.NODE_NETWORK,
      { ip: connection.peer.host, port: connection.peer.port },
      { ip: '0.0.0.0', port: this.options.port },
      this.localNonce,
      this.startHeight
    );

    const message = this.protocol.createMessage(MESSAGE_COMMANDS.VERSION, payload);
    connection.socket.write(message);
  }

  /**
   * Handle version message
   */
  private handleVersionMessage(connection: PeerConnection, payload: Buffer): void {
    try {
      const version = this.protocol.parseVersionMessage(payload);
      connection.version = version;
      connection.peer.version = version.version;
      connection.peer.services = version.services;

      // Send verack
      const verackMessage = this.protocol.createMessage(MESSAGE_COMMANDS.VERACK, Buffer.alloc(0));
      connection.socket.write(verackMessage);

      // If we haven't sent our version yet, send it now
      if (!connection.handshakeComplete) {
        this.sendVersionMessage(connection);
      }

      console.log(`Received version from ${connection.peer.host}: v${version.version}`);
    } catch (error) {
      console.error('Failed to parse version message:', error);
      connection.socket.destroy();
    }
  }

  /**
   * Handle verack message
   */
  private handleVerackMessage(connection: PeerConnection): void {
    connection.handshakeComplete = true;
    console.log(`Handshake complete with ${connection.peer.host}:${connection.peer.port}`);
    this.emit('peer:handshake', connection.peer);
  }

  /**
   * Handle ping message
   */
  private handlePingMessage(connection: PeerConnection, payload: Buffer): void {
    if (payload.length >= 8) {
      const nonce = payload.readBigUInt64LE(0);
      const pongPayload = this.protocol.createPongMessage(nonce);
      const pongMessage = this.protocol.createMessage(MESSAGE_COMMANDS.PONG, pongPayload);
      connection.socket.write(pongMessage);
    }
  }

  /**
   * Handle pong message
   */
  private handlePongMessage(connection: PeerConnection, payload: Buffer): void {
    // Pong received - connection is alive
    connection.lastSeen = Date.now();
  }

  /**
   * Handle inventory message
   */
  private handleInvMessage(connection: PeerConnection, payload: Buffer): void {
    try {
      const items = this.protocol.parseInvMessage(payload);
      this.emit('inv', { peer: connection.peer, items });
    } catch (error) {
      console.error('Failed to parse inv message:', error);
    }
  }

  /**
   * Handle getdata message
   */
  private handleGetDataMessage(connection: PeerConnection, payload: Buffer): void {
    try {
      const items = this.protocol.parseInvMessage(payload); // Same format as inv
      this.emit('getdata', { peer: connection.peer, items });
    } catch (error) {
      console.error('Failed to parse getdata message:', error);
    }
  }

  /**
   * Handle block message
   */
  private handleBlockMessage(connection: PeerConnection, payload: Buffer): void {
    this.emit('block', { peer: connection.peer, blockData: payload });
  }

  /**
   * Handle transaction message
   */
  private handleTxMessage(connection: PeerConnection, payload: Buffer): void {
    this.emit('transaction', { peer: connection.peer, txData: payload });
  }

  /**
   * Handle addr message
   */
  private handleAddrMessage(connection: PeerConnection, payload: Buffer): void {
    try {
      const addresses = this.protocol.parseAddrMessage(payload);
      
      for (const addr of addresses) {
        const peer: Peer = {
          id: crypto.randomUUID(),
          host: addr.ip,
          port: addr.port,
          version: 0,
          services: addr.services,
          lastSeen: addr.time * 1000, // Convert to milliseconds
          connected: false,
        };
        
        this.addKnownPeer(peer);
      }

      this.emit('addr', { peer: connection.peer, addresses });
    } catch (error) {
      console.error('Failed to parse addr message:', error);
    }
  }
}
