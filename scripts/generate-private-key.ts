import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import * as bitcoin from "bitcoinjs-lib";
import { randomBytes } from "crypto";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { bitcoinNetwork } from "./helpers/config";
import { handleApiError } from "./helpers/handle-api-error";

interface Arguments {
  compressed?: boolean;
  testnet?: boolean;
  count?: number;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    compressed: {
      alias: "c",
      describe: "Generate compressed private key (default: true)",
      type: "boolean",
      default: true,
    },
    testnet: {
      alias: "t",
      describe: "Generate testnet private key (default: false)",
      type: "boolean",
      default: false,
    },
    count: {
      alias: "n",
      describe: "Number of private keys to generate (default: 1)",
      type: "number",
      default: 1,
      coerce: (arg) => {
        if (arg < 1 || arg > 10) {
          throw new Error("Count must be between 1 and 10");
        }
        return arg;
      },
    },
  })
  .example("$0", "Generate a single compressed mainnet private key")
  .example("$0 --testnet", "Generate a testnet private key")
  .example("$0 --count 5", "Generate 5 private keys")
  .example("$0 -c false", "Generate an uncompressed private key")
  .help()
  .parseSync() as Arguments;

const { compressed, testnet, count } = argv;

/**
 * Generate a new Bitcoin private key
 * @param network The Bitcoin network to use
 * @param compressed Whether to generate a compressed key
 * @returns Object containing WIF, hex, and address information
 */
const generatePrivateKey = (network: bitcoin.Network, compressed: boolean) => {
  const ECPair = ECPairFactory(ecc);
  
  // Generate 32 bytes of random data for the private key
  const privateKeyBytes = randomBytes(32);
  
  // Create key pair from the random bytes
  const keyPair = ECPair.fromPrivateKey(Buffer.from(privateKeyBytes), {
    network,
    compressed,
  });
  
  // Get the WIF format
  const wif = keyPair.toWIF();
  
  // Get the hex format
  const hex = privateKeyBytes.toString("hex");
  
  // Generate the corresponding address
  const { address } = bitcoin.payments.p2pkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });
  
  // Generate the corresponding segwit address
  const { address: segwitAddress } = bitcoin.payments.p2wpkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });
  
  return {
    wif,
    hex,
    address,
    segwitAddress,
    compressed,
    network: network === bitcoin.networks.testnet ? "testnet" : "mainnet",
  };
};

(async () => {
  const spinner = ora("Generating Bitcoin private key(s)").start();
  
  try {
    // Determine network
    const network = testnet ? bitcoin.networks.testnet : bitcoinNetwork;
    
    const keyCount = count ?? 1;
    spinner.text = `Generating ${keyCount} private key${keyCount > 1 ? "s" : ""}`;
    
    const keys = [];
    for (let i = 0; i < keyCount; i++) {
      const keyData = generatePrivateKey(network, compressed ?? true);
      keys.push(keyData);
    }
    
    spinner.succeed(`Successfully generated ${keyCount} Bitcoin private key${keyCount > 1 ? "s" : ""}`);
    
    // Display results
    console.log("\n" + "=".repeat(80));
    console.log("🔑 GENERATED BITCOIN PRIVATE KEY(S)");
    console.log("=".repeat(80));
    
    keys.forEach((key, index) => {
      if (keyCount > 1) {
        console.log(`\n📋 Key #${index + 1}:`);
        console.log("-".repeat(40));
      }
      
      console.log(`Network:           ${key.network}`);
      console.log(`Compressed:        ${key.compressed}`);
      console.log(`Private Key (WIF): ${key.wif}`);
      console.log(`Private Key (Hex): ${key.hex}`);
      console.log(`P2PKH Address:     ${key.address}`);
      console.log(`P2WPKH Address:    ${key.segwitAddress}`);
      
      if (index < keys.length - 1) {
        console.log();
      }
    });
    
    console.log("\n" + "=".repeat(80));
    console.log("⚠️  SECURITY WARNING:");
    console.log("• Keep your private key(s) secure and never share them");
    console.log("• Anyone with access to the private key can control the funds");
    console.log("• Consider using a hardware wallet for large amounts");
    console.log("=".repeat(80));
    
  } catch (error: unknown) {
    spinner.fail("Private key generation failed");
    await handleApiError(error, "generating private key");
  }
})(); 