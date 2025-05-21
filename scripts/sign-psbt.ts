import { Psbt } from "bitcoinjs-lib";
import mempoolJS from "@mempool/mempool.js";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork } from "./helpers/config";

interface Arguments {
  psbt: string;
  broadcast: boolean;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    psbt: {
      alias: "p",
      describe: "PSBT hex string to sign",
      type: "string",
      demandOption: true,
    },
    broadcast: {
      alias: "b",
      describe: "Broadcast the transaction after signing",
      type: "boolean",
      default: false,
    },
  })
  .example('$0 --psbt "70736274ff01..."', "Sign the provided PSBT")
  .example('$0 -p "70736274ff01..." --broadcast', "Sign and broadcast the transaction")
  .help()
  .parseSync() as Arguments;

const { psbt: psbtHex, broadcast } = argv;

const broadcastTx = async (txHex: string) => {
  const spinner = ora("Broadcasting transaction").start();
  try {
    const {
      bitcoin: { transactions },
    } = mempoolJS({
      hostname: "mempool.space",
      network: "signet",
    });

    const txid = await transactions.postTx({ txhex: txHex });
    spinner.succeed(`Transaction broadcasted successfully`);
    console.log("\nTransaction details:", {
      txid,
      hex: txHex.slice(0, 64) + "...", // Show first 32 bytes of hex
    });
    return txid;
  } catch (error: unknown) {
    spinner.fail("Failed to broadcast transaction");
    console.error("\nError details:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
};

(async () => {
  const spinner = ora("Starting PSBT signing process").start();

  try {
    spinner.text = "Initializing PSBT";
    // Initialize the PSBT
    const psbt = Psbt.fromHex(psbtHex);

    spinner.text = "Initializing key pair";
    // Get key pair using helper
    const keyPair = getKeyPair(bitcoinNetwork);

    spinner.text = "Signing PSBT inputs";
    // Sign all inputs
    psbt.signAllInputs({
      publicKey: Buffer.from(keyPair.publicKey),
      sign: (input: Buffer) => {
        return Buffer.from(keyPair.sign(input));
      },
      signSchnorr: (input: Buffer) => {
        return Buffer.from(keyPair.signSchnorr(input));
      },
      network: bitcoinNetwork,
    });

    spinner.text = "Finalizing PSBT";
    // Finalize all inputs
    psbt.finalizeAllInputs();

    const txHex = psbt.extractTransaction().toHex();
    spinner.succeed("PSBT signed and finalized successfully");

    console.log("\nTransaction details:", {
      psbtHex: psbt.toHex().slice(0, 64) + "...", // Show first 32 bytes of PSBT hex
      txHex: txHex.slice(0, 64) + "...", // Show first 32 bytes of transaction hex
    });

    if (broadcast) {
      await broadcastTx(txHex);
    } else {
      console.log("\nTransaction not broadcasted (use --broadcast flag to broadcast)");
    }
  } catch (error: unknown) {
    spinner.fail("PSBT signing process failed");
    console.error("\nError details:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
})();
