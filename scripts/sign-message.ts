import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import * as bitcoinMessage from "bitcoinjs-message";
import * as bitcoin from "bitcoinjs-lib";
import { btcPrivateKeyWIF } from "./private-keys";
import ora from "ora";

/**
 * Config
 */
const message = "Hello, world!";
const privateKeyWIF = btcPrivateKeyWIF;
const network = bitcoin.networks.testnet; // testnet === signet

(async () => {
  const spinner = ora("Starting message signing process").start();

  try {
    spinner.text = "Initializing key pair";
    // Create ECPair from WIF private key
    const ECPair = ECPairFactory(ecc);
    const keyPair = ECPair.fromWIF(privateKeyWIF, network);

    spinner.text = "Signing message";
    // Sign the message
    const signature = bitcoinMessage.sign(
      message,
      Buffer.from(keyPair.privateKey!),
      keyPair.compressed
    );
    const signatureBase64 = signature.toString("base64");

    spinner.text = "Getting address for verification";
    // Get the address for verification
    const { address } = bitcoin.payments.p2pkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network: bitcoin.networks.testnet,
    });

    spinner.text = "Verifying signature";
    // Verify the signature
    const isValid = bitcoinMessage.verify(message, address!, signatureBase64);

    if (!isValid) {
      spinner.fail("Signature verification failed");
      throw new Error("Generated signature is invalid");
    }

    spinner.succeed("Message signed and verified successfully");
    console.log("\nMessage details:", {
      message,
      address,
      signature: signatureBase64,
      verified: isValid,
    });
  } catch (error) {
    spinner.fail("Message signing process failed");
    console.error("\nError details:", error);
    throw error;
  }
})();
