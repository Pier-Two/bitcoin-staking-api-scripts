import { payments, Transaction } from "bitcoinjs-lib";
import { cosmosMnemonic } from "./helpers/private-keys";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { AxiosError } from "axios";
import { DirectSecp256k1HdWallet, makeCosmoshubPath } from "@cosmjs/proto-signing";
import { SigningStargateClient, StdFee } from "@cosmjs/stargate";
import { createBbnRegistry } from "./helpers/create-bbn-registry";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { signPsbt } from "./helpers/sign-psbt";
import { signMessageBIP322 } from "./helpers/sign-message-bip322";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork, babylonChainId, rpcEndpoints } from "./helpers/config";
import { Api, GetStakingStatusResponseDto, StakingParamsDto } from "./generated/api";
import { apiBaseUrl } from "./helpers/config";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";

// Initialize the API client
const api = new Api({
  baseUrl: apiBaseUrl,
});

interface Arguments {
  amount: number;
  timeLock: number;
  autoFund: boolean;
  feeRate?: number;
  skipVerificationWait?: boolean;
  pollInterval?: number;
  txid?: string;
  resumeStage?: "verification" | "finalization";
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    amount: {
      alias: "a",
      describe: "Amount to stake in satoshis",
      type: "number",
      default: 50000,
    },
    timeLock: {
      alias: "t",
      describe: "Time lock in blocks",
      type: "number",
      default: 10000,
    },
    autoFund: {
      alias: "f",
      describe: "Auto fund the transaction",
      type: "boolean",
      default: true,
    },
    feeRate: {
      alias: "fr",
      describe: "Fee rate in satoshis per byte",
      type: "number",
      default: 10,
    },
    skipVerificationWait: {
      alias: "s",
      describe: "Skip waiting for pre-stake verification",
      type: "boolean",
      default: false,
    },
    pollInterval: {
      alias: "p",
      describe: "Poll interval in milliseconds",
      type: "number",
      default: 30000,
    },
    txid: {
      alias: "i",
      describe: "Transaction ID to resume from (if process was interrupted)",
      type: "string",
    },
    resumeStage: {
      alias: "r",
      describe: "Stage to resume from (verification or finalization)",
      type: "string",
      choices: ["verification", "finalization"] as const,
    },
  })
  .example("$0", "Pre-stake with default parameters")
  .example(
    "$0 --amount 100000 --timeLock 5000",
    "Pre-stake 100,000 satoshis with a 5000 block timelock",
  )
  .example("$0 --skipVerificationWait", "Skip waiting for verification")
  .example("$0 --txid abc123def456 --resumeStage verification", "Resume from verification stage")
  .help()
  .parseSync() as Arguments;

const params = {
  amountSatoshi: argv.amount,
  timeLock: argv.timeLock,
  autoFund: argv.autoFund,
  feeRate: argv.feeRate || 10,
};

/**
 * Polls the staking status until the pre-stake is verified
 * @param txid The transaction ID to check
 * @param pollIntervalMs The interval between status checks in milliseconds
 * @returns The final staking status response
 */
const waitForVerification = async (
  txid: string,
  pollIntervalMs: number,
): Promise<GetStakingStatusResponseDto> => {
  const spinner = ora(`Waiting for pre-stake verification...`).start();

  // Add message about cancellation and resuming
  spinner.info(`Press Ctrl+C to cancel. You can resume later with:
  pnpm pre-stake --txid ${txid} --resumeStage verification`);

  // Restart the spinner after the info message
  spinner.start(`Waiting for pre-stake verification...`);

  // Register SIGINT handler for clean exit
  const sigintHandler = () => {
    spinner.warn(`
Pre-stake verification wait cancelled. Your pre-stake registration is still active.
To resume later, run:
  pnpm pre-stake --txid ${txid} --resumeStage verification`);
    process.exit(0);
  };

  process.on("SIGINT", sigintHandler);

  try {
    while (true) {
      const response = await api.bitcoin.getStakingStatus(txid);
      const status = response.data;
      const preStakeStatus = status.data.preStakeStatus;

      spinner.text = `Waiting for verification - Status: ${preStakeStatus || "pending"}`;

      if (preStakeStatus === "verified") {
        spinner.succeed(`Pre-stake registration verified! Covenant signatures received.`);
        // Remove the handler once done
        process.removeListener("SIGINT", sigintHandler);
        return status.data;
      } else if (preStakeStatus === "rejected") {
        spinner.fail(`Pre-stake registration was rejected`);
        process.removeListener("SIGINT", sigintHandler);
        throw new Error("Pre-stake registration was rejected by Babylon");
      }

      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  } catch (error) {
    // If an error occurs, make sure to remove the handler
    process.removeListener("SIGINT", sigintHandler);
    throw error;
  }
};

const preStake = async () => {
  // Check if API server is running
  await ensureApiHealthy();

  const spinner = ora("Starting pre-stake registration process").start();

  try {
    // Get key pair using helper
    const keyPair = getKeyPair(bitcoinNetwork);

    // Fetch staking parameters to get actual requirements and validate inputs
    let stakingParams: StakingParamsDto | undefined;
    try {
      spinner.text = "Fetching staking parameters";
      const response = await api.bitcoin.getStakingParams();
      stakingParams = response.data.data.params;

      // Validate amount
      if (params.amountSatoshi < stakingParams.minStakingValueSat) {
        throw new Error(
          `Amount ${params.amountSatoshi} is below minimum staking amount of ${stakingParams.minStakingValueSat} satoshis`,
        );
      }
      if (params.amountSatoshi > stakingParams.maxStakingValueSat) {
        throw new Error(
          `Amount ${params.amountSatoshi} exceeds maximum staking amount of ${stakingParams.maxStakingValueSat} satoshis`,
        );
      }

      // Validate timelock
      if (params.timeLock < stakingParams.minStakingTimeBlocks) {
        throw new Error(
          `Time lock ${params.timeLock} is below minimum of ${stakingParams.minStakingTimeBlocks} blocks`,
        );
      }
      if (params.timeLock > stakingParams.maxStakingTimeBlocks) {
        throw new Error(
          `Time lock ${params.timeLock} exceeds maximum of ${stakingParams.maxStakingTimeBlocks} blocks`,
        );
      }

      // Check if staking is open
      if (!stakingParams.isStakingOpen) {
        throw new Error("Staking is currently closed on the network");
      }

      spinner.succeed(`Validated staking parameters:`);
      console.log(
        `  - Amount: ${params.amountSatoshi} satoshis (min: ${stakingParams.minStakingValueSat}, max: ${stakingParams.maxStakingValueSat})`,
      );
      console.log(
        `  - Time lock: ${params.timeLock} blocks (min: ${stakingParams.minStakingTimeBlocks}, max: ${stakingParams.maxStakingTimeBlocks})`,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("Amount") ||
          error.message.includes("Time lock") ||
          error.message.includes("Staking is"))
      ) {
        spinner.fail(error.message);
        process.exit(1);
      }
      spinner.warn("Failed to fetch staking parameters, using defaults");
    }

    // Variables that will be used in different stages
    let txid: string;
    let finalStatus: GetStakingStatusResponseDto | undefined;
    let babylonTxBase64: string | undefined;
    let unsignedStakingPsbt: string | undefined;
    let storedUnsignedPsbt: string | undefined; // Store the PSBT from initial creation
    let signedStakingTx: Transaction | undefined; // Store the signed transaction

    // If we're resuming from an existing txid
    if (argv.txid && argv.resumeStage) {
      txid = argv.txid;
      spinner.succeed(`Resuming process for transaction: ${txid} at stage: ${argv.resumeStage}`);

      // If resuming at finalization, skip to that stage
      if (argv.resumeStage === "finalization") {
        // Get current status to check if verified
        const statusResponse = await api.bitcoin.getStakingStatus(txid);
        const currentStatus = statusResponse.data.data;

        if (currentStatus.preStakeStatus !== "verified") {
          throw new Error("Pre-stake must be verified before finalization");
        }

        // Get the unsigned PSBT from the status response
        if (!currentStatus.unsignedStakingPsbt) {
          console.error("Pre-stake status:", {
            status: currentStatus.status,
            preStakeStatus: currentStatus.preStakeStatus,
            registrationType: currentStatus.registrationType,
            hasUnsignedPsbt: !!currentStatus.unsignedStakingPsbt,
          });
          throw new Error(
            "Unsigned staking PSBT not found in pre-stake details. This may indicate the pre-stake was not created properly or the API is not returning the PSBT field.",
          );
        }

        // Jump directly to finalization
        finalStatus = currentStatus;
        unsignedStakingPsbt = currentStatus.unsignedStakingPsbt;
      }
      // If resuming at verification, we'll continue through the normal flow
    } else if (argv.txid && !argv.resumeStage) {
      // If only txid is provided, assume verification stage
      txid = argv.txid;
      spinner.succeed(`Resuming process for transaction: ${txid} at verification stage`);
    } else {
      // Normal flow - create a new pre-stake registration
      spinner.info(`Parameters: ${JSON.stringify(params)}`);

      // We need to get the Babylon address early for pre-stake
      spinner.start("Preparing Babylon wallet");
      const wallet = await DirectSecp256k1HdWallet.fromMnemonic(cosmosMnemonic, {
        prefix: "bbn",
        hdPaths: [makeCosmoshubPath(0)],
      });

      const [firstAccount] = await wallet.getAccounts();
      const babylonAddress = firstAccount.address;
      spinner.succeed(`Using Babylon address: ${babylonAddress}`);

      spinner.start("Building pre-stake staking transaction");
      const response = await api.bitcoin.buildPreStakeStakingTransaction({
        ...params,
        publicKey: Buffer.from(keyPair.publicKey).toString("hex"),
        stakingAddress: payments.p2wpkh({
          pubkey: Buffer.from(keyPair.publicKey),
          network: bitcoinNetwork,
        }).address!,
        babylonAddress: babylonAddress,
      });

      txid = response.data.data.stakingTxId;
      unsignedStakingPsbt = response.data.data.unsignedStakingPsbt;
      storedUnsignedPsbt = response.data.data.unsignedStakingPsbt; // Store for later use

      spinner.succeed(`Pre-stake staking transaction created with txid: ${txid}`);
      console.log(`  - Unsigned staking PSBT ready for signing`);

      // Sign the staking transaction first
      spinner.start("Signing staking transaction");
      const signedStakingPsbt = await signPsbt(unsignedStakingPsbt, keyPair, bitcoinNetwork);
      signedStakingTx = signedStakingPsbt.extractTransaction();
      spinner.succeed("Staking transaction signed");

      // Check if this pre-stake already has a Babylon transaction
      const statusCheck = await api.bitcoin.getStakingStatus(txid);
      if (statusCheck.data.data.babylonRegistrationTxHash) {
        spinner.info(
          `Pre-stake already submitted to Babylon with tx: ${statusCheck.data.data.babylonRegistrationTxHash}`,
        );
        // Skip to verification stage - no need to submit again
      } else {
        // Get delegation payloads with the signed staking transaction
        spinner.start("Getting delegation payloads for signed transaction");
        const delegationResponse = await api.bitcoin.getDelegationPayloadsPreStake({
          stakingTxId: txid,
          babylonAddress: babylonAddress,
          signedStakingTxHex: signedStakingTx.toHex(),
        });

        spinner.succeed("Delegation payloads received");

        // Sign the delegation payloads
        spinner.start("Signing delegation payloads");
        const signedSlashingPsbt = await signPsbt(
          delegationResponse.data.data.slashingPsbtHex,
          keyPair,
          bitcoinNetwork,
        );

        const signedUnbondingSlashingPsbt = await signPsbt(
          delegationResponse.data.data.unbondingSlashingPsbtHex,
          keyPair,
          bitcoinNetwork,
        );

        // Use BIP322 for proof of possession instead of ECDSA
        const signedBabylonAddress = await signMessageBIP322(
          delegationResponse.data.data.babylonAddress,
          keyPair,
          bitcoinNetwork,
        );

        spinner.succeed("Delegation payloads signed");

        // Build the Babylon transaction with signed payloads
        spinner.start("Building Babylon transaction with signed payloads");
        const babylonTxResponse = await api.bitcoin.buildBabylonPreStakeTransaction({
          stakingTxId: txid,
          slashingPsbtHex: signedSlashingPsbt.toHex(),
          unbondingSlashingPsbtHex: signedUnbondingSlashingPsbt.toHex(),
          babylonAddress: signedBabylonAddress,
        });

        babylonTxBase64 = babylonTxResponse.data.data.babylonRegistrationTransaction;

        spinner.succeed("Babylon transaction built");
        console.log(`  - Gas estimate: ${babylonTxResponse.data.data.gasEstimate}`);

        // Decode and sign the Babylon transaction
        spinner.start("Signing Babylon registration transaction");
        const messageBuffer = Buffer.from(babylonTxBase64!, "base64");

        // Debug: log the buffer length
        console.log(`  - Message buffer length: ${messageBuffer.length}`);

        const decodedMessage = btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);

        const endpoint = rpcEndpoints[babylonChainId];
        if (!endpoint) {
          throw new Error(`No RPC endpoint found for chain ${babylonChainId}`);
        }

        const client = await SigningStargateClient.connectWithSigner(endpoint, wallet, {
          registry: createBbnRegistry(),
        });

        // Estimate gas
        const gasEstimate = await client.simulate(
          firstAccount.address,
          [
            {
              typeUrl: "/babylon.btcstaking.v1.MsgCreateBTCDelegation",
              value: decodedMessage,
            },
          ],
          "pre-stake registration",
        );

        const gasWanted = Math.ceil(gasEstimate * 1.5);
        const fee: StdFee = {
          amount: [{ denom: "ubbn", amount: (gasWanted * 0.002).toFixed(0) }],
          gas: gasWanted.toString(),
        };

        // Sign and broadcast the transaction
        spinner.text = "Broadcasting pre-stake registration to Babylon";
        const tx = await client.signAndBroadcast(
          firstAccount.address,
          [
            {
              typeUrl: "/babylon.btcstaking.v1.MsgCreateBTCDelegation",
              value: decodedMessage,
            },
          ],
          fee,
          "pre-stake registration",
        );

        const babylonTxHash = tx.transactionHash;
        spinner.succeed(`Babylon transaction broadcasted with hash: ${babylonTxHash}`);

        // Submit the transaction hash to the API
        spinner.start("Submitting pre-stake registration details to API");
        const submitResponse = await api.bitcoin.submitPreStakeRegistration({
          stakingTxId: txid,
          babylonTxHash: babylonTxHash,
        });

        spinner.succeed(
          `Pre-stake registration submitted! Babylon tx: ${submitResponse.data.data.txId}`,
        );
      }
    }

    // Handle verification stage if not skipped and not jumping directly to finalization
    if (!argv.skipVerificationWait && (!argv.resumeStage || argv.resumeStage === "verification")) {
      // Wait for verification
      finalStatus = await waitForVerification(txid, argv.pollInterval!);
      console.log("\nPre-stake verification complete:", {
        status: finalStatus.status,
        preStakeStatus: finalStatus.preStakeStatus,
        hasCovenantSignatures:
          !!finalStatus.covenantSignatures && finalStatus.covenantSignatures.length > 0,
      });

      // Use the stored unsigned PSBT for finalization, or get it from status if resuming
      unsignedStakingPsbt = storedUnsignedPsbt || finalStatus.unsignedStakingPsbt;
    } else if (argv.skipVerificationWait) {
      spinner.info("Skipping verification wait");
      console.log("\nTo finalize later, run:");
      console.log(`  pnpm pre-stake --txid ${txid} --resumeStage finalization`);
      return;
    }

    // Finalization stage - we already have the signed transaction
    // In the new flow, we sign the staking transaction before getting delegation payloads
    // So we don't need to sign it again during finalization
    if (!storedUnsignedPsbt && !argv.resumeStage) {
      throw new Error("No staking transaction found. This should not happen in normal flow.");
    }

    // If resuming, we need to sign the transaction again
    let finalSignedStakingTx: string;
    if (argv.resumeStage === "finalization") {
      if (!unsignedStakingPsbt) {
        throw new Error("No unsigned staking PSBT found when resuming finalization.");
      }
      spinner.start("Signing Bitcoin transaction for finalization");
      const signedPsbt = await signPsbt(unsignedStakingPsbt, keyPair, bitcoinNetwork);
      finalSignedStakingTx = signedPsbt.extractTransaction().toHex();
    } else {
      // In normal flow, we already signed it earlier
      if (!signedStakingTx) {
        throw new Error(
          "Signed staking transaction not found. This should not happen in normal flow.",
        );
      }
      finalSignedStakingTx = signedStakingTx.toHex();
    }

    console.log(finalSignedStakingTx);

    spinner.start("Finalizing pre-stake by broadcasting Bitcoin transaction");
    const finalizeResponse = await api.bitcoin.finalizePreStake({
      stakingTxId: txid,
      signedStakingTx: finalSignedStakingTx,
    });

    spinner.succeed("Pre-stake finalized successfully!");
    console.log("\nBitcoin transaction details:", {
      txId: finalizeResponse.data.data.txId,
    });

    console.log("\nPre-stake registration completed! Your stake is now active on Bitcoin.");
    console.log(`Track your Bitcoin transaction: ${finalizeResponse.data.data.txId}`);
  } catch (error: unknown) {
    spinner.fail("Pre-stake process failed");

    // Handle different error types
    if (error instanceof AxiosError) {
      console.error("\nError details:");
      if (error.response) {
        console.error("Status:", error.response.status);
        console.error("Response:", JSON.stringify(error.response.data, null, 2));
      } else if (error.request) {
        console.error("No response received from server");
      } else {
        console.error("Error:", error.message);
      }
    } else if (error instanceof Response) {
      console.error("\nAPI Error:");
      console.error("Status:", error.status);
      console.error("Status Text:", error.statusText);

      error
        .json()
        .then((errorBody) => {
          console.error("Response:", JSON.stringify(errorBody, null, 2));
          process.exit(1);
        })
        .catch(() => {
          error
            .text()
            .then((errorText) => {
              console.error("Response:", errorText);
              process.exit(1);
            })
            .catch(() => {
              console.error("Could not read response body");
              process.exit(1);
            });
        });
      return;
    } else if (error instanceof Error) {
      console.error("\nError:", error.message);
      if (error.stack) {
        console.error("\nStack trace:", error.stack);
      }
    } else {
      console.error("\nUnknown error:", String(error));
    }

    process.exit(1);
  }
};

preStake();
