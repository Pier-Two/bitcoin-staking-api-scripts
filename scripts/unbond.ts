import { signPsbt } from "./helpers/sign-psbt";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork } from "./helpers/config";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import ora from "ora";
import { AxiosError } from "axios";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";
import { Api } from "./generated/api";
import { apiBaseUrl } from "./helpers/config";

// Initialize the API client
const api = new Api({
  baseUrl: apiBaseUrl,
});
interface Arguments {
  txid: string;
  verbose?: boolean;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    txid: {
      alias: "t",
      describe: "Staking transaction ID to unbond",
      type: "string",
      demandOption: true,
    },
    verbose: {
      alias: "v",
      describe: "Show verbose output",
      type: "boolean",
      default: false,
    },
  })
  .example("$0 --txid abc123def456", "Unbond the staking transaction with ID abc123def456")
  .example("$0 -t abc123def456 --verbose", "Unbond with verbose logging")
  .help()
  .parseSync() as Arguments;

const { txid: STAKING_TX_ID, verbose } = argv;

/**
 * 1. Build the unbonding transaction (PSBT)
 * 2. Sign it with the staker's private key
 * 3. Submit the signed transaction to be combined with covenant signatures
 */
async function unbondWithSigning() {
  // Check if API server is running
  await ensureApiHealthy();

  const spinner = ora(
    `Starting unbonding process for staking transaction: ${STAKING_TX_ID}`,
  ).start();

  try {
    // Get the key pair using our helper
    const keyPair = getKeyPair(bitcoinNetwork);

    // Step 1: Get the unbonding PSBT from the API
    spinner.text = "Building unbonding transaction...";
    const buildResponse = await api.bitcoin.buildUnbondingTransaction({
      stakingTxId: STAKING_TX_ID,
    });

    if (verbose) {
      spinner.info("API Response received");
      console.log(JSON.stringify(buildResponse.data, null, 2));
      spinner.start("Processing response data");
    }

    // Extract data from the response
    const { unbondingPsbt, instructions, stakingParamVersion } = buildResponse.data.data;

    if (!unbondingPsbt) {
      throw new Error("No unbondingPsbt received from API");
    }

    if (verbose) {
      spinner.info(`Received unbonding PSBT: ${unbondingPsbt.substring(0, 50)}...`);
      spinner.info(`Instructions: ${instructions}`);
      spinner.info(`Staking Parameter Version: ${stakingParamVersion}`);
      spinner.start("Signing PSBT with staker's private key");
    } else {
      spinner.text = "Signing PSBT with staker's private key";
    }

    // Step 2: Sign the PSBT with the staker's private key
    const signedPsbt = await signPsbt(unbondingPsbt, keyPair, bitcoinNetwork);

    const signedTransactionHex = signedPsbt.extractTransaction().toHex();

    if (verbose) {
      spinner.info(`Signed PSBT: ${signedTransactionHex.substring(0, 50)}...`);
      spinner.start("Submitting signed transaction");
    } else {
      spinner.text = "Submitting signed transaction";
    }

    // Step 3: Submit the signed transaction
    if (verbose) {
      console.log(
        "Submitting payload:",
        JSON.stringify(
          {
            staking_tx_id: STAKING_TX_ID,
            signed_unbonding_tx: signedTransactionHex,
          },
          null,
          2,
        ),
      );
    }

    const submitResponse = await api.bitcoin.submitUnbondingTransaction({
      stakingTxId: STAKING_TX_ID,
      signedUnbondingTx: signedTransactionHex,
    });

    spinner.succeed("Unbonding transaction has been processed successfully");

    if (verbose) {
      console.log("\nSubmission response:", JSON.stringify(submitResponse.data, null, 2));
    } else {
      console.log("\nTransaction details:", {
        staking_tx_id: STAKING_TX_ID,
        status: "Unbonded",
      });
    }

    return submitResponse;
  } catch (error: unknown) {
    spinner.fail("Error during unbonding process");

    if (error instanceof AxiosError) {
      // The request was made and the server responded with a status code
      // that falls out of the range of 2xx
      console.error(`Status: ${error.response?.status}`);
      console.error(`Data: ${JSON.stringify(error.response?.data, null, 2)}`);
    } else if (error instanceof Error && "request" in error) {
      // The request was made but no response was received
      console.error("No response received from server");
    } else {
      // Something happened in setting up the request that triggered an Error
      console.error(`Error message: ${error instanceof Error ? error.message : String(error)}`);
    }

    process.exit(1);
  }
}

// Run the function
unbondWithSigning();
