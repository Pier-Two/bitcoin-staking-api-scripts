import * as bitcoin from "bitcoinjs-lib";
import ora from "ora";
import { signMessage } from "./helpers/sign-message";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork } from "./helpers/config";

/**
 * Config
 */
const message = "Hello, world!";

(async () => {
  const spinner = ora("Starting message signing process").start();

  try {
    spinner.text = "Initializing key pair";
    // Get key pair using helper
    const keyPair = getKeyPair(bitcoinNetwork);

    spinner.text = "Signing message and verifying";
    // Sign the message using helper
    const signatureBase64 = await signMessage(message, keyPair, bitcoinNetwork);

    spinner.text = "Getting address for display";
    // Get the address for display purposes
    const { address } = bitcoin.payments.p2pkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network: bitcoinNetwork,
    });

    spinner.succeed("Message signed and verified successfully");
    console.log("\nMessage details:", {
      message,
      address,
      signature: signatureBase64,
      verified: true,
    });
  } catch (error) {
    spinner.fail("Message signing process failed");
    console.error("\nError details:", error);
    throw error;
  }
})();
