import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import * as bitcoin from "bitcoinjs-lib";
import * as bip39 from "bip39";
import { BIP32Factory } from "bip32";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { bitcoinNetwork } from "./helpers/config";
import { handleApiError } from "./helpers/handle-api-error";

// Initialize ECC library for bitcoinjs-lib
bitcoin.initEccLib(ecc);

interface Arguments {
  mnemonic?: string;
  testnet?: boolean;
  path?: string;
  compressed?: boolean;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    mnemonic: {
      alias: "m",
      describe: "BIP39 mnemonic phrase (12 or 24 words)",
      type: "string",
      demandOption: true,
    },
    testnet: {
      alias: "t",
      describe: "Use testnet network (default: true)",
      type: "boolean",
      default: true,
    },
    path: {
      alias: "p",
      describe: "Derivation path (default: m/44'/1'/0'/0/0)",
      type: "string",
      default: "m/44'/1'/0'/0/0",
    },
    compressed: {
      alias: "c",
      describe: "Generate compressed private key (default: true)",
      type: "boolean",
      default: true,
    },
  })
  .example('$0 -m "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"', "Convert mnemonic to private key")
  .example("$0 -m \"...\" --testnet", "Convert mnemonic to testnet private key")
  .example("$0 -m \"...\" --path \"m/84'/0'/0'/0/0\"", "Use custom derivation path (P2WPKH)")
  .example("$0 -m \"...\" --compressed false", "Generate uncompressed private key")
  .help()
  .parseSync() as Arguments;

const { mnemonic, testnet, path, compressed } = argv;

/**
 * Convert mnemonic to private key
 * @param mnemonicPhrase The BIP39 mnemonic phrase
 * @param network The Bitcoin network to use
 * @param derivationPath The BIP32 derivation path
 * @param isCompressed Whether to generate a compressed key
 * @returns Object containing WIF, hex, and address information
 */
const mnemonicToPrivateKey = (
  mnemonicPhrase: string,
  network: bitcoin.Network,
  derivationPath: string,
  isCompressed: boolean
) => {
  const ECPair = ECPairFactory(ecc);
  const bip32 = BIP32Factory(ecc);
  
  // Validate mnemonic
  if (!bip39.validateMnemonic(mnemonicPhrase)) {
    throw new Error("Invalid mnemonic phrase");
  }
  
  // Convert mnemonic to seed
  const seed = bip39.mnemonicToSeedSync(mnemonicPhrase);
  
  // Create master node from seed
  const masterNode = bip32.fromSeed(seed, network);
  
  // Derive child key from path
  const childNode = masterNode.derivePath(derivationPath);
  
  if (!childNode.privateKey) {
    throw new Error("Unable to derive private key from mnemonic");
  }
  
  // Create key pair from derived private key
  const keyPair = ECPair.fromPrivateKey(childNode.privateKey, {
    network,
    compressed: isCompressed,
  });
  
  // Get the WIF format
  const wif = keyPair.toWIF();
  
  // Get the hex format
  const hex = Buffer.from(childNode.privateKey).toString("hex");
  
  // Generate the corresponding P2PKH address
  const { address } = bitcoin.payments.p2pkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });
  
  // Generate the corresponding P2WPKH address (segwit)
  const { address: segwitAddress } = bitcoin.payments.p2wpkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });
  
  // Generate the corresponding P2SH-P2WPKH address (wrapped segwit)
  const { address: wrappedSegwitAddress } = bitcoin.payments.p2sh({
    redeem: bitcoin.payments.p2wpkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network,
    }),
    network,
  });
  
  // Generate the corresponding P2TR address (taproot)
  const { address: taprootAddress } = bitcoin.payments.p2tr({
    internalPubkey: Buffer.from(keyPair.publicKey).subarray(1, 33), // Remove first byte for x-only pubkey
    network,
  });
  
  return {
    wif,
    hex,
    address,
    segwitAddress,
    wrappedSegwitAddress,
    taprootAddress,
    compressed: isCompressed,
    network: network === bitcoin.networks.testnet ? "testnet" : "mainnet",
    derivationPath,
    publicKey: Buffer.from(keyPair.publicKey).toString("hex"),
  };
};

(async () => {
  const spinner = ora("Converting mnemonic to private key").start();
  
  try {
    // Determine network
    const network = testnet ? bitcoin.networks.testnet : bitcoinNetwork;
    
    // Clean up mnemonic (remove extra spaces, normalize case)
    const cleanMnemonic = mnemonic!.trim().toLowerCase().replace(/\s+/g, " ");
    
    const keyData = mnemonicToPrivateKey(
      cleanMnemonic,
      network,
      path!,
      compressed!
    );
    
    spinner.succeed("Successfully converted mnemonic to private key");
    
    // Display results
    console.log("\n" + "=".repeat(80));
    console.log("🔑 MNEMONIC TO PRIVATE KEY CONVERSION");
    console.log("=".repeat(80));
    
    console.log(`Network:                ${keyData.network}`);
    console.log(`Derivation Path:        ${keyData.derivationPath}`);
    console.log(`Compressed:             ${keyData.compressed}`);
    console.log(`Private Key (WIF):      ${keyData.wif}`);
    console.log(`Private Key (Hex):      ${keyData.hex}`);
    console.log(`Public Key (Hex):       ${keyData.publicKey}`);
    console.log(`P2PKH Address:          ${keyData.address}`);
    console.log(`P2WPKH Address:         ${keyData.segwitAddress}`);
    console.log(`Nested Segwit Address:  ${keyData.wrappedSegwitAddress}`);
    console.log(`P2TR Address:           ${keyData.taprootAddress}`);
    
    console.log("\n" + "=".repeat(80));
    console.log("⚠️  SECURITY WARNING:");
    console.log("• Keep your private key and mnemonic secure and never share them");
    console.log("• Anyone with access to the private key or mnemonic can control the funds");
    console.log("• Consider using a hardware wallet for large amounts");
    console.log("• Make sure to run this script in a secure environment");
    console.log("=".repeat(80));
    
  } catch (error: unknown) {
    spinner.fail("Mnemonic to private key conversion failed");
    await handleApiError(error, "converting mnemonic to private key");
  }
})(); 