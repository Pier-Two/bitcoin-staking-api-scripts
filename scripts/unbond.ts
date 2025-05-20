import { signPsbt } from "./helpers/sign-psbt";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork } from "./helpers/config";
import { stakingApiClient } from "./api/staking-api-client";

const STAKING_TX_ID = process.argv[2];

// Check if required arguments are provided
if (!STAKING_TX_ID) {
  console.error("Please provide a staking transaction ID");
  process.exit(1);
}

// Get the key pair using our helper
const keyPair = getKeyPair(bitcoinNetwork);

/**
 * 1. Build the unbonding transaction (PSBT)
 * 2. Sign it with the staker's private key
 * 3. Submit the signed transaction to be combined with covenant signatures
 */
async function unbondWithSigning() {
  try {
    console.log(
      `Starting unbonding process for staking transaction: ${STAKING_TX_ID}`
    );

    // Step 1: Get the unbonding PSBT from the API
    console.log("Step 1: Building unbonding transaction...");
    const buildResponse = await stakingApiClient.buildUnbondingTransaction({
      staking_tx_id: STAKING_TX_ID,
    });

    console.log("API Response:", JSON.stringify(buildResponse.data, null, 2));

    // Extract data from the response
    const { unbonding_psbt, instructions, staking_param_version } =
      buildResponse.data;

    if (!unbonding_psbt) {
      throw new Error("No unbonding_psbt received from API");
    }

    console.log(
      `Received unbonding PSBT (first 50 chars): ${unbonding_psbt.substring(
        0,
        50
      )}...`
    );
    console.log(`Instructions: ${instructions}`);
    console.log(`Staking Parameter Version: ${staking_param_version}`);

    // Step 2: Sign the PSBT with the staker's private key
    console.log("\nStep 2: Signing the PSBT with staker's private key...");

    // Use our helper function to sign the PSBT
    const signedPsbt = await signPsbt(unbonding_psbt, keyPair, bitcoinNetwork);

    const signedTransactionHex = signedPsbt.extractTransaction().toHex();
    console.log(
      `Signed PSBT (first 50 chars): ${signedTransactionHex.substring(
        0,
        50
      )}...`
    );

    // Step 3: Submit the signed transaction
    console.log("\nStep 3: Submitting signed transaction...");
    // According to the docs, we need to use the PSBT hex, not the tx hex
    // Try both ways - first with the PSBT hex
    console.log(
      "Submitting with PSBT hex payload:",
      JSON.stringify(
        {
          staking_tx_id: STAKING_TX_ID,
          signed_unbonding_tx: signedTransactionHex,
        },
        null,
        2
      )
    );

    const submitResponse = await stakingApiClient.submitUnbondingTransaction({
      staking_tx_id: STAKING_TX_ID,
      signed_unbonding_tx: signedTransactionHex,
    });

    console.log(
      "Submission response:",
      JSON.stringify(submitResponse, null, 2)
    );

    // Get the response data
    const submitResponseData = submitResponse.data;

    console.log("Success! Unbonding transaction has been processed:");
    console.log(submitResponseData);

    return submitResponse;
  } catch (error) {
    console.error("Error during unbonding process:");
    if (error.response) {
      // The request was made and the server responded with a status code
      // that falls out of the range of 2xx
      console.error(`Status: ${error.response.status}`);
      console.error(`Data: ${JSON.stringify(error.response.data, null, 2)}`);
    } else if (error.request) {
      // The request was made but no response was received
      console.error("No response received from server");
    } else {
      // Something happened in setting up the request that triggered an Error
      console.error(`Error message: ${error.message}`);
    }
    throw error;
  }
}

// Run the function
unbondWithSigning()
  .then(() => {
    console.log("Unbonding process completed successfully");
    process.exit(0);
  })
  .catch(() => {
    console.error("Unbonding process failed");
    process.exit(1);
  });
