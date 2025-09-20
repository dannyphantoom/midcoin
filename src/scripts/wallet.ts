#!/usr/bin/env ts-node

import * as path from 'path';
import { Wallet } from '../wallet/wallet';
import { createP2PKHAddress } from '../wallet/keys';

const args = process.argv.slice(2);
const command = args[0];

const WALLET_PATH = path.join(process.cwd(), 'data', 'wallet.json');

async function main(): Promise<void> {
  switch (command) {
    case 'create':
      await createWallet();
      break;
    case 'info':
      await walletInfo();
      break;
    case 'newaddress':
      await newAddress();
      break;
    case 'addresses':
      await listAddresses();
      break;
    case 'balance':
      await getBalance();
      break;
    case 'export':
      await exportPrivateKey(args[1]);
      break;
    case 'import':
      await importPrivateKey(args[1], args[2]);
      break;
    default:
      printUsage();
  }
}

async function createWallet(): Promise<void> {
  console.log('Creating new wallet...');
  const wallet = Wallet.create('testnet');
  wallet.save(WALLET_PATH);
  
  console.log('Wallet created successfully!');
  console.log(`Saved to: ${WALLET_PATH}`);
  
  const addresses = wallet.getAddresses();
  if (addresses.length > 0) {
    console.log(`Default address: ${addresses[0].address}`);
  }
}

async function walletInfo(): Promise<void> {
  try {
    const wallet = Wallet.load(WALLET_PATH);
    const info = wallet.getInfo();
    
    console.log('Wallet Information:');
    console.log(`Network: ${info.network}`);
    console.log(`Addresses: ${info.addressCount}`);
    console.log(`Private Keys: ${info.keyCount}`);
    console.log(`Watch-only: ${info.watchOnlyCount}`);
  } catch (error) {
    console.error('Failed to load wallet:', error);
  }
}

async function newAddress(): Promise<void> {
  try {
    const wallet = Wallet.load(WALLET_PATH);
    const label = args[1] || 'Generated';
    const address = wallet.generateNewAddress(label);
    
    wallet.save(WALLET_PATH);
    
    console.log(`New address generated: ${address.address}`);
    console.log(`Label: ${label}`);
  } catch (error) {
    console.error('Failed to generate address:', error);
  }
}

async function listAddresses(): Promise<void> {
  try {
    const wallet = Wallet.load(WALLET_PATH);
    const addresses = wallet.getAddresses();
    
    console.log('Wallet Addresses:');
    addresses.forEach((addr, index) => {
      console.log(`${index + 1}. ${addr.address} (${addr.type})`);
    });
  } catch (error) {
    console.error('Failed to list addresses:', error);
  }
}

async function getBalance(): Promise<void> {
  try {
    const wallet = Wallet.load(WALLET_PATH);
    
    // For demo purposes, show 0 balance since we need UTXO data
    console.log('Wallet Balance:');
    console.log('Confirmed: 0.00000000 MID');
    console.log('Unconfirmed: 0.00000000 MID');
    console.log('Total: 0.00000000 MID');
    console.log('\nNote: Balance calculation requires connection to node');
  } catch (error) {
    console.error('Failed to get balance:', error);
  }
}

async function exportPrivateKey(address: string): Promise<void> {
  if (!address) {
    console.error('Usage: export <address>');
    return;
  }

  try {
    const wallet = Wallet.load(WALLET_PATH);
    const wif = wallet.exportPrivateKey(address);
    
    console.log(`Private key for ${address}:`);
    console.log(wif);
    console.log('\nWARNING: Keep this private key secure!');
  } catch (error) {
    console.error('Failed to export private key:', error);
  }
}

async function importPrivateKey(wif: string, label?: string): Promise<void> {
  if (!wif) {
    console.error('Usage: import <wif> [label]');
    return;
  }

  try {
    const wallet = Wallet.load(WALLET_PATH);
    const address = wallet.importPrivateKey(wif, label);
    
    wallet.save(WALLET_PATH);
    
    console.log(`Private key imported successfully!`);
    console.log(`Address: ${address.address}`);
    if (label) console.log(`Label: ${label}`);
  } catch (error) {
    console.error('Failed to import private key:', error);
  }
}

function printUsage(): void {
  console.log('MidCoin Wallet CLI');
  console.log('');
  console.log('Usage:');
  console.log('  wallet create                 - Create new wallet');
  console.log('  wallet info                   - Show wallet information');
  console.log('  wallet newaddress [label]     - Generate new address');
  console.log('  wallet addresses              - List all addresses');
  console.log('  wallet balance                - Show wallet balance');
  console.log('  wallet export <address>       - Export private key');
  console.log('  wallet import <wif> [label]   - Import private key');
}

main().catch(console.error);
