import { payments } from "bitcoinjs-lib";
import * as bitcoin from "bitcoinjs-lib";
import { DirectSecp256k1HdWallet, makeCosmoshubPath } from "@cosmjs/proto-signing";
import ora from "ora";
import { getKeyPair } from "./helpers/get-key-pair";
import { btcPrivateKeyWIF, cosmosMnemonic } from "./helpers/private-keys";
import { bitcoinNetwork } from "./helpers/config";
import { handleApiError } from "./helpers/handle-api-error";

async function main() {
  const spinner = ora("Loading addresses from private keys").start();

  try {
    // Get Bitcoin key pair from WIF private key
    spinner.text = "Getting Bitcoin key pair";
    const keyPair = getKeyPair(bitcoinNetwork);

    // Generate different Bitcoin address types
    const p2pkhAddress = payments.p2pkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network: bitcoinNetwork,
    }).address!;

    const p2wpkhAddress = payments.p2wpkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network: bitcoinNetwork,
    }).address!;

    const p2shP2wpkhAddress = payments.p2sh({
      redeem: payments.p2wpkh({
        pubkey: Buffer.from(keyPair.publicKey),
        network: bitcoinNetwork,
      }),
      network: bitcoinNetwork,
    }).address!;

    // Get Babylon address from mnemonic
    spinner.text = "Getting Babylon address from mnemonic";
    const wallet = await DirectSecp256k1HdWallet.fromMnemonic(cosmosMnemonic, {
      prefix: "bbn",
      hdPaths: [makeCosmoshubPath(0)],
    });

    const [firstAccount] = await wallet.getAccounts();
    const babylonAddress = firstAccount.address;

    spinner.succeed("Addresses loaded successfully");

    // Display results
    console.log("\n" + "=".repeat(80));
    console.log("🔑 ADDRESSES FROM .ENV PRIVATE KEYS");
    console.log("=".repeat(80));
    
    console.log("\n📍 Bitcoin Addresses:");
    console.log(`  P2PKH Address:      ${p2pkhAddress}`);
    console.log(`  P2WPKH Address:     ${p2wpkhAddress}`);
    console.log(`  P2SH-P2WPKH Address: ${p2shP2wpkhAddress}`);
    
    console.log("\n🌟 Babylon Address:");
    console.log(`  Babylon Address:    ${babylonAddress}`);
    
    console.log("\n📋 Key Information:");
    console.log(`  Public Key (Hex):   ${Buffer.from(keyPair.publicKey).toString("hex")}`);
    console.log(`  Compressed:         ${keyPair.compressed}`);
    console.log(`  Network:            ${bitcoinNetwork === bitcoin.networks.bitcoin ? "mainnet" : "testnet"}`);
    
    console.log("\n" + "=".repeat(80));
    console.log("💡 Tips:");
    console.log("• P2WPKH is the most commonly used address type for staking");
    console.log("• Make sure these addresses match what you expect");
    console.log("• Keep your private keys secure and never share them");
    console.log("=".repeat(80));

  } catch (error: unknown) {
    spinner.fail("Failed to load addresses");
    await handleApiError(error, "loading addresses from private keys");
  }
}

main().catch(console.error); 