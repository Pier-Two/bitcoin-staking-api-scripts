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
  type: "early_unbonded" | "timelock_expired" | "slashing";
  verbose?: boolean;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    txid: {
      alias: "t",
      describe: "Staking transaction ID to withdraw from",
      type: "string",
      demandOption: true,
    },
    type: {
      alias: "y",
      describe: "Type of withdrawal",
      type: "string",
      choices: ["early_unbonded", "timelock_expired", "slashing"] as const,
      default: "early_unbonded" as const,
    },
    verbose: {
      alias: "v",
      describe: "Show verbose output",
      type: "boolean",
      default: false,
    },
  })
  .example("$0 --txid abc123 --type early_unbonded", "Withdraw from early unbonded stake")
  .example("$0 -t abc123 -y timelock_expired", "Withdraw from timelock expired stake")
  .example("$0 -t abc123 --verbose", "Withdraw with verbose logging")
  .help()
  .parseSync() as Arguments;

const { txid: STAKING_TX_ID, type: WITHDRAWAL_TYPE, verbose } = argv;

/**
 * 1. Build the withdrawal transaction (PSBT)
 * 2. Sign it with the staker's private key
 * 3. Submit the signed transaction to the Bitcoin network
 */
async function withdrawWithSigning() {
  // Check if API server is running
  await ensureApiHealthy();

  const spinner = ora(
    `Starting ${WITHDRAWAL_TYPE} withdrawal for staking transaction: ${STAKING_TX_ID}`,
  ).start();

  try {
    // Get the key pair using our helper
    const keyPair = getKeyPair(bitcoinNetwork);

    // First, check the staking status
    spinner.text = "Checking staking status...";
    const statusResponse = await api.bitcoin.getStakingStatus(STAKING_TX_ID);

    if (verbose) {
      spinner.info("Current staking status:");
      console.log(JSON.stringify(statusResponse.data, null, 2));
      spinner.start("Validating withdrawal eligibility");
    }

    // Validate withdrawal eligibility based on type
    const status = statusResponse.data.data;
    switch (WITHDRAWAL_TYPE) {
      case "early_unbonded":
        if (!status.unbondingTransaction?.confirmed) {
          throw new Error("Early unbonded withdrawal requires a confirmed unbonding transaction");
        }
        break;
      case "timelock_expired":
        if (!status.stakingTransaction.confirmed) {
          throw new Error("Timelock expired withdrawal requires a confirmed staking transaction");
        }
        break;
      case "slashing":
        throw new Error("Slashing withdrawal is not yet implemented");
    }

    // Step 1: Build the withdrawal PSBT from the API
    spinner.text = "Building withdrawal transaction...";
    const buildResponse = await api.bitcoin.buildWithdrawalTransaction({
      stakingTxId: STAKING_TX_ID,
      withdrawalType: WITHDRAWAL_TYPE,
    });

    if (verbose) {
      spinner.info("API Response received");
      console.log(JSON.stringify(buildResponse.data, null, 2));
      spinner.start("Processing response data");
    }

    // Extract data from the response
    const { withdrawalPsbt, instructions, stakingParamVersion, feeRate } = buildResponse.data.data;

    if (!withdrawalPsbt) {
      throw new Error("No withdrawalPsbt received from API");
    }

    if (verbose) {
      spinner.info(`Received withdrawal PSBT: ${withdrawalPsbt.substring(0, 50)}...`);
      spinner.info(`Instructions: ${instructions}`);
      spinner.info(`Staking Parameter Version: ${stakingParamVersion}`);
      spinner.info(`Fee Rate: ${feeRate} sat/vB`);
      spinner.start("Signing PSBT with staker's private key");
    } else {
      spinner.text = "Signing PSBT with staker's private key";
    }

    // Step 2: Sign the PSBT with the staker's private key
    const signedPsbt = await signPsbt(withdrawalPsbt, keyPair, bitcoinNetwork);

    const signedTransactionHex = signedPsbt.extractTransaction().toHex();

    if (verbose) {
      spinner.info(`Signed transaction: ${signedTransactionHex.substring(0, 50)}...`);
      spinner.info(`Transaction ID: ${signedPsbt.extractTransaction().getId()}`);
      spinner.start("Submitting signed withdrawal transaction");
    } else {
      spinner.text = "Submitting signed withdrawal transaction";
    }

    // Step 3: Submit the signed withdrawal transaction
    if (verbose) {
      console.log(
        "Submitting payload:",
        JSON.stringify(
          {
            stakingTxId: STAKING_TX_ID,
            signedWithdrawalTx: signedTransactionHex,
            withdrawalType: WITHDRAWAL_TYPE,
          },
          null,
          2,
        ),
      );
    }

    const submitResponse = await api.bitcoin.submitWithdrawalTransaction({
      stakingTxId: STAKING_TX_ID,
      signedWithdrawalTx: signedTransactionHex,
      withdrawalType: WITHDRAWAL_TYPE,
    });

    spinner.succeed("Withdrawal transaction has been broadcasted successfully");

    if (verbose) {
      console.log("\nSubmission response:", JSON.stringify(submitResponse.data, null, 2));
    }

    // Display the result
    console.log("\n✅ Withdrawal Details:");
    console.log(`- Staking TX ID: ${STAKING_TX_ID}`);
    console.log(`- Withdrawal Type: ${WITHDRAWAL_TYPE}`);
    console.log(`- Withdrawal TX ID: ${submitResponse.data.data.withdrawalTxId}`);
    console.log(`- Message: ${submitResponse.data.message}`);

    return submitResponse;
  } catch (error: unknown) {
    spinner.fail("Error during withdrawal process");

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
withdrawWithSigning();
