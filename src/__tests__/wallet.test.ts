import { generateNewPrivateKey, createP2PKHAddress, validateAddress } from '../wallet/keys';
import { Wallet } from '../wallet/wallet';

describe('Wallet System', () => {
  describe('Key Generation', () => {
    test('Generate new private key creates valid key', () => {
      const privateKey = generateNewPrivateKey();
      
      expect(privateKey.key).toHaveLength(64); // 32 bytes as hex
      expect(privateKey.publicKey.x).toHaveLength(64);
      expect(privateKey.publicKey.y).toHaveLength(64);
      expect(privateKey.publicKey.compressed).toBe(true);
    });

    test('Create P2PKH address from public key', () => {
      const privateKey = generateNewPrivateKey();
      const address = createP2PKHAddress(privateKey.publicKey, 'testnet');
      
      expect(address.address).toBeDefined();
      expect(address.type).toBe('p2pkh');
      expect(address.hash160).toHaveLength(40); // 20 bytes as hex
    });

    test('Address validation works correctly', () => {
      const privateKey = generateNewPrivateKey();
      const address = createP2PKHAddress(privateKey.publicKey, 'testnet');
      
      const validation = validateAddress(address.address);
      
      expect(validation.valid).toBe(true);
      expect(validation.type).toBe('p2pkh');
      expect(validation.network).toBe('testnet');
    });
  });

  describe('Wallet Operations', () => {
    test('Create new wallet', () => {
      const wallet = Wallet.create('testnet');
      const info = wallet.getInfo();
      
      expect(info.network).toBe('testnet');
      expect(info.keyCount).toBeGreaterThan(0);
      expect(info.addressCount).toBeGreaterThan(0);
    });

    test('Generate new address', () => {
      const wallet = Wallet.create('testnet');
      const initialCount = wallet.getAddresses().length;
      
      const newAddress = wallet.generateNewAddress('Test Address');
      const finalCount = wallet.getAddresses().length;
      
      expect(finalCount).toBe(initialCount + 1);
      expect(newAddress.address).toBeDefined();
      expect(newAddress.type).toBe('p2pkh');
    });

    test('Check own address', () => {
      const wallet = Wallet.create('testnet');
      const address = wallet.generateNewAddress();
      
      expect(wallet.isOwnAddress(address.address)).toBe(true);
      expect(wallet.isOwnAddress('invalid-address')).toBe(false);
    });

    test('Get private key for address', () => {
      const wallet = Wallet.create('testnet');
      const address = wallet.generateNewAddress();
      
      const privateKey = wallet.getPrivateKey(address.address);
      
      expect(privateKey).toBeDefined();
      expect(privateKey).toHaveLength(64);
    });
  });
});
