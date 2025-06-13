import * as bitcoin from "bitcoinjs-lib";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { signMessage } from "./helpers/sign-message";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork } from "./helpers/config";
import { handleApiError } from "./helpers/handle-api-error";

interface Arguments {
  message: string;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    message: {
      alias: "m",
      describe: "Message to sign",
      type: "string",
      demandOption: true,
    },
  })
  .example('$0 --message "Hello, world!"', 'Sign the message "Hello, world!"')
  .example('$0 -m "Hello, world!"', "Sign the message using the short flag")
  .help()
  .parseSync() as Arguments;

const { message } = argv;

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
  } catch (error: unknown) {
    spinner.fail("Message signing process failed");
    await handleApiError(error, "signing message");
  }
})();
