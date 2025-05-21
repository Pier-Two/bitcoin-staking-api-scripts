import { payments } from "bitcoinjs-lib";
import { cosmosMnemonic } from "./helpers/private-keys";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { DirectSecp256k1HdWallet, makeCosmoshubPath } from "@cosmjs/proto-signing";
import { SigningStargateClient, StdFee } from "@cosmjs/stargate";
import { createBbnRegistry } from "./helpers/create-bbn-registry";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { signPsbt } from "./helpers/sign-psbt";
import { signMessage } from "./helpers/sign-message";
import { broadcastTx } from "./helpers/broadcast-tx";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork, babylonChainId, rpcEndpoints } from "./helpers/config";
import { stakingApiClient, StakingStatusResponse } from "./api/staking-api-client";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";

interface Arguments {
  amount: number;
  timeLock: number;
  autoFund: boolean;
  requiredConfirmations?: number;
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
    requiredConfirmations: {
      alias: "c",
      describe: "Required confirmations before proceeding with delegation",
      type: "number",
      default: 10,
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
  .example("$0 -a 100000 -t 5000 -c 1", "Proceed after 1 confirmation")
  .example("$0 --skipConfirmationWait", "Skip waiting for confirmations")
  .example("$0 --txid abc123def456", "Resume from waiting for confirmations")
  .help()
  .parseSync() as Arguments;

const params = {
  amount_satoshi: argv.amount,
  time_lock: argv.timeLock,
  auto_fund: argv.autoFund,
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
): Promise<StakingStatusResponse> => {
  const spinner = ora("Waiting for transaction confirmations").start();

  // Add message about cancellation and resuming
  spinner.info(`Press Ctrl+C to cancel. You can resume later with:
  pnpm delegate --txid ${txid}`);

  // Register SIGINT handler for clean exit
  const sigintHandler = () => {
    spinner.warn(`
Confirmation wait cancelled. Your staking transaction is still active.
To resume later, run:
  pnpm delegate --txid ${txid}`);
    process.exit(0);
  };

  process.on("SIGINT", sigintHandler);

  try {
    while (true) {
      const status = await stakingApiClient.getStakingStatus(txid);
      const depth = status.data.staking_transaction.depth;

      spinner.text = `Waiting for confirmations (${depth}/${requiredConfirmations}) - Status: ${status.data.status}`;

      if (depth >= requiredConfirmations) {
        spinner.succeed(`Transaction confirmed with ${depth} confirmations`);
        // Remove the handler once done
        process.removeListener("SIGINT", sigintHandler);
        return status;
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

    // Variables that will be used in different stages
    let txid: string;
    let finalStatus: StakingStatusResponse | undefined;

    // If we're resuming from an existing txid
    if (argv.txid) {
      txid = argv.txid;
      spinner.succeed(`Resuming process for transaction: ${txid}`);
    } else {
      // Normal flow - create a new staking transaction
      spinner.info(`Parameters: ${JSON.stringify(params)}`);

      spinner.start("Building staking transaction");
      const response = await stakingApiClient.buildStakingTransaction({
        ...params,
        public_key: Buffer.from(keyPair.publicKey).toString("hex"),
        staking_address: payments.p2wpkh({
          pubkey: Buffer.from(keyPair.publicKey),
          network: bitcoinNetwork,
        }).address!,
      });

      spinner.text = "Signing transaction";
      const signedPsbt = await signPsbt(response.data.unsigned_staking_tx, keyPair, bitcoinNetwork);

      spinner.text = "Broadcasting transaction";
      txid = await broadcastTx(signedPsbt.extractTransaction().toHex());
      spinner.succeed(`Transaction broadcasted with txid: ${txid}`);
    }

    // Handle confirmations stage if not skipped
    if (!argv.skipConfirmationWait) {
      // Wait for confirmations
      finalStatus = await waitForConfirmations(
        txid,
        argv.requiredConfirmations!,
        argv.pollInterval!,
      );
      console.log("\nFinal staking status:", {
        status: finalStatus.data.status,
        explanation: finalStatus.data.status_explanation,
        confirmations: finalStatus.data.staking_transaction.depth,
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

    const delegationPayloads = await stakingApiClient.getDelegationPayloads({
      staking_tx_id: txid,
      babylon_address: firstAccount.address,
    });

    spinner.text = "Signing delegation payloads";
    const signedSlashingPsbt = await signPsbt(
      delegationPayloads.data.slashingPsbtHex,
      keyPair,
      bitcoinNetwork,
    );

    const signedUnbondingSlashingPsbt = await signPsbt(
      delegationPayloads.data.unbondingSlashingPsbtHex,
      keyPair,
      bitcoinNetwork,
    );

    const signedBabylonAddress = await signMessage(
      delegationPayloads.data.babylonAddress,
      keyPair,
      bitcoinNetwork,
    );

    spinner.text = "Building registration transaction";
    const registrationTransaction = await stakingApiClient.buildRegistrationTransaction({
      staking_tx_id: txid,
      signed_payloads: {
        slashing_psbt_hex: signedSlashingPsbt.toHex(),
        unbonding_slashing_psbt_hex: signedUnbondingSlashingPsbt.toHex(),
        babylon_address: signedBabylonAddress,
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

    const messageBuffer = Buffer.from(registrationTransaction.data.transaction, "base64");

    const decodedMessage = btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);

    const gasWanted = Math.ceil(registrationTransaction.data.gas_estimate * 1.5);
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
    console.error("\nError details:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
};

delegate();
