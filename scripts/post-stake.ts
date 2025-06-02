import { payments } from "bitcoinjs-lib";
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
import { signMessage } from "./helpers/sign-message";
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
  skipConfirmationWait?: boolean;
  pollInterval?: number;
  txid?: string;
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
    skipConfirmationWait: {
      alias: "s",
      describe: "Skip waiting for confirmations",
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
  })
  .example("$0", "Delegate with default parameters")
  .example(
    "$0 --amount 100000 --timeLock 5000",
    "Delegate 100,000 satoshis with a 5000 block timelock",
  )
  .example("$0 --skipConfirmationWait", "Skip waiting for confirmations")
  .example("$0 --txid abc123def456", "Resume from waiting for confirmations")
  .help()
  .parseSync() as Arguments;

const params = {
  amountSatoshi: argv.amount,
  timeLock: argv.timeLock,
  autoFund: argv.autoFund,
};

/**
 * Polls the staking status until the transaction has at least the required confirmations
 * @param txid The transaction ID to check
 * @param requiredConfirmations The number of confirmations required
 * @param pollIntervalMs The interval between status checks in milliseconds
 * @returns The final staking status response
 */
const waitForConfirmations = async (
  txid: string,
  requiredConfirmations: number,
  pollIntervalMs: number,
): Promise<GetStakingStatusResponseDto> => {
  const spinner = ora(`Waiting for ${requiredConfirmations} confirmations...`).start();

  // Add message about cancellation and resuming
  spinner.info(`Press Ctrl+C to cancel. You can resume later with:
  pnpm post-stake --txid ${txid}`);

  // Restart the spinner after the info message
  spinner.start(`Waiting for ${requiredConfirmations} confirmations...`);

  // Register SIGINT handler for clean exit
  const sigintHandler = () => {
    spinner.warn(`
Confirmation wait cancelled. Your staking transaction is still active.
To resume later, run:
  pnpm post-stake --txid ${txid}`);
    process.exit(0);
  };

  process.on("SIGINT", sigintHandler);

  try {
    while (true) {
      const response = await api.bitcoin.getStakingStatus(txid);
      const status = response.data;
      const depth = status.data.stakingTransaction.depth;

      spinner.text = `Waiting for confirmations (${depth}/${requiredConfirmations}) - Status: ${status.data.status}`;

      if (depth >= requiredConfirmations) {
        spinner.succeed(`Transaction confirmed with ${depth} confirmations`);
        // Remove the handler once done
        process.removeListener("SIGINT", sigintHandler);
        return status.data;
      }

      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  } catch (error) {
    // If an error occurs, make sure to remove the handler
    process.removeListener("SIGINT", sigintHandler);
    throw error;
  }
};

const delegate = async () => {
  // Check if API server is running
  await ensureApiHealthy();

  const spinner = ora("Starting delegation process").start();

  try {
    // Get key pair using helper
    const keyPair = getKeyPair(bitcoinNetwork);

    // Fetch staking parameters to get actual requirements and validate inputs
    let requiredConfirmations = 10; // Default fallback
    let stakingParams: StakingParamsDto | undefined;
    try {
      spinner.text = "Fetching staking parameters";
      const response = await api.bitcoin.getStakingParams();
      stakingParams = response.data.data.params;
      requiredConfirmations = stakingParams.confirmationDepth;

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
      console.log(`  - Required confirmations: ${requiredConfirmations}`);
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

    // If we're resuming from an existing txid
    if (argv.txid) {
      txid = argv.txid;
      spinner.succeed(`Resuming process for transaction: ${txid}`);
    } else {
      // Normal flow - create a new staking transaction
      spinner.info(`Parameters: ${JSON.stringify(params)}`);

      spinner.start("Building staking transaction");
      const response = await api.bitcoin.buildStakingTransaction({
        ...params,
        publicKey: Buffer.from(keyPair.publicKey).toString("hex"),
        stakingAddress: payments.p2wpkh({
          pubkey: Buffer.from(keyPair.publicKey),
          network: bitcoinNetwork,
        }).address!,
      });

      spinner.text = "Signing transaction";
      const signedPsbt = await signPsbt(
        response.data.data.unsignedStakingTx,
        keyPair,
        bitcoinNetwork,
      );

      spinner.text = "Submitting signed transaction to API for broadcasting";
      const submitResponse = await api.bitcoin.submitStakingTransaction({
        stakingTxId: response.data.data.stakingTxId,
        signedStakingTx: signedPsbt.extractTransaction().toHex(),
      });

      txid = submitResponse.data.data.txId;
      spinner.succeed(`Transaction submitted and broadcasted with txid: ${txid}`);

      // Verify the transaction ID matches the expected one
      if (response.data.data.stakingTxId !== txid) {
        spinner.warn(
          `Warning: Calculated txid differs from API response: ${response.data.data.stakingTxId}`,
        );
      }
    }

    // Handle confirmations stage if not skipped
    if (!argv.skipConfirmationWait) {
      // Wait for confirmations
      finalStatus = await waitForConfirmations(txid, requiredConfirmations, argv.pollInterval!);
      console.log("\nFinal staking status:", {
        status: finalStatus.status,
        explanation: finalStatus.statusExplanation,
        confirmations: finalStatus.stakingTransaction.depth,
      });
    } else {
      spinner.info("Skipping confirmation wait");
    }

    // Always proceed to delegation stage
    spinner.start("Preparing delegation payloads");
    // Create a wallet from the mnemonic
    const wallet = await DirectSecp256k1HdWallet.fromMnemonic(cosmosMnemonic, {
      prefix: "bbn",
      hdPaths: [makeCosmoshubPath(0)],
    });

    const [firstAccount] = await wallet.getAccounts();
    spinner.text = "Getting delegation payloads";

    const delegationPayloads = await api.bitcoin.getDelegationPayloads({
      stakingTxId: txid,
      babylonAddress: firstAccount.address,
    });

    spinner.text = "Signing delegation payloads";
    const signedSlashingPsbt = await signPsbt(
      delegationPayloads.data.data.slashingPsbtHex,
      keyPair,
      bitcoinNetwork,
    );

    const signedUnbondingSlashingPsbt = await signPsbt(
      delegationPayloads.data.data.unbondingSlashingPsbtHex,
      keyPair,
      bitcoinNetwork,
    );

    const signedBabylonAddress = await signMessage(
      delegationPayloads.data.data.babylonAddress,
      keyPair,
      bitcoinNetwork,
    );

    spinner.text = "Building registration transaction";
    const registrationTransaction = await api.bitcoin.buildRegistrationTransaction({
      stakingTxId: txid,
      signedPayloads: {
        slashingPsbtHex: signedSlashingPsbt.toHex(),
        unbondingSlashingPsbtHex: signedUnbondingSlashingPsbt.toHex(),
        babylonAddress: signedBabylonAddress,
      },
    });

    spinner.text = "Connecting to Babylon network";
    const endpoint = rpcEndpoints[babylonChainId];
    if (!endpoint) {
      throw new Error(`No RPC endpoint found for chain ${babylonChainId}`);
    }

    const client = await SigningStargateClient.connectWithSigner(endpoint, wallet, {
      registry: createBbnRegistry(),
    });

    const messageBuffer = Buffer.from(registrationTransaction.data.data.transaction, "base64");

    const decodedMessage = btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);

    const gasWanted = Math.ceil(registrationTransaction.data.data.gasEstimate * 1.5);
    const fee: StdFee = {
      amount: [{ denom: "ubbn", amount: (gasWanted * 0.002).toFixed(0) }],
      gas: gasWanted.toString(),
    };

    const txMessage = {
      typeUrl: "/babylon.btcstaking.v1.MsgCreateBTCDelegation",
      value: decodedMessage,
    };

    spinner.text = "Broadcasting registration transaction";
    const tx = await client.signAndBroadcast(
      firstAccount.address,
      [txMessage],
      fee,
      `estimate transaction fee for ${txMessage.typeUrl}`,
    );

    spinner.succeed("Delegation process completed successfully!");
    console.log("\nTransaction details:", {
      txHash: tx.transactionHash,
      height: tx.height,
      gasUsed: tx.gasUsed,
      gasWanted: tx.gasWanted,
    });
  } catch (error: unknown) {
    spinner.fail("Delegation process failed");

    // Handle different error types
    if (error instanceof AxiosError) {
      console.error("\nError details:");
      if (error.response) {
        // The request was made and the server responded with a status code
        // that falls out of the range of 2xx
        console.error("Status:", error.response.status);
        console.error("Response:", JSON.stringify(error.response.data, null, 2));
      } else if (error.request) {
        // The request was made but no response was received
        console.error("No response received from server");
      } else {
        // Something happened in setting up the request that triggered an Error
        console.error("Error:", error.message);
      }
    } else if (error instanceof Response) {
      // Handle Response objects from the generated API client
      console.error("\nAPI Error:");
      console.error("Status:", error.status);
      console.error("Status Text:", error.statusText);

      // Try to get the response body
      error
        .json()
        .then((errorBody) => {
          console.error("Response:", JSON.stringify(errorBody, null, 2));
          process.exit(1);
        })
        .catch(() => {
          // If we can't parse as JSON, try text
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
      return; // Don't exit immediately, wait for async operations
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

delegate();
