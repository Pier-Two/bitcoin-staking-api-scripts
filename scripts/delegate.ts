import { payments } from "bitcoinjs-lib";
import { cosmosMnemonic } from "./helpers/private-keys";
import ora from "ora";
import {
  DirectSecp256k1HdWallet,
  makeCosmoshubPath,
} from "@cosmjs/proto-signing";
import { SigningStargateClient, StdFee } from "@cosmjs/stargate";
import { createBbnRegistry } from "./helpers/create-bbn-registry";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { signPsbt } from "./helpers/sign-psbt";
import { signMessage } from "./helpers/sign-message";
import { broadcastTx } from "./helpers/broadcast-tx";
import { getKeyPair } from "./helpers/get-key-pair";
import { bitcoinNetwork, babylonChainId, rpcEndpoints } from "./helpers/config";
import {
  stakingApiClient,
  StakingStatusResponse,
} from "./api/staking-api-client";

const params = {
  amount_satoshi: 50000,
  time_lock: 10000,
  auto_fund: true,
};

/**
 * Polls the staking status until the transaction has at least 10 confirmations
 * @param txid The transaction ID to check
 * @param requiredConfirmations The number of confirmations required (default: 10)
 * @param pollIntervalMs The interval between status checks in milliseconds (default: 30000)
 * @returns The final staking status response
 */
const waitForConfirmations = async (
  txid: string,
  requiredConfirmations: number = 10,
  pollIntervalMs: number = 30000
): Promise<StakingStatusResponse> => {
  const spinner = ora("Waiting for transaction confirmations").start();

  while (true) {
    const status = await stakingApiClient.getStakingStatus(txid);
    const depth = status.data.staking_transaction.depth;

    spinner.text = `Waiting for confirmations (${depth}/${requiredConfirmations}) - Status: ${status.data.status}`;

    if (depth >= requiredConfirmations) {
      spinner.succeed(`Transaction confirmed with ${depth} confirmations`);
      return status;
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
};

const delegate = async () => {
  const spinner = ora("Starting delegation process").start();

  try {
    // Get key pair using helper
    const keyPair = getKeyPair(bitcoinNetwork);

    spinner.text = "Building staking transaction";
    const response = await stakingApiClient.buildStakingTransaction({
      ...params,
      public_key: Buffer.from(keyPair.publicKey).toString("hex"),
      staking_address: payments.p2wpkh({
        pubkey: Buffer.from(keyPair.publicKey),
        network: bitcoinNetwork,
      }).address!,
    });

    spinner.text = "Signing transaction";
    const signedPsbt = await signPsbt(
      response.data.unsigned_staking_tx,
      keyPair,
      bitcoinNetwork
    );

    spinner.text = "Broadcasting transaction";
    const txid = await broadcastTx(signedPsbt.extractTransaction().toHex());
    spinner.succeed(`Transaction broadcasted with txid: ${txid}`);

    // Wait for confirmations
    const finalStatus = await waitForConfirmations(txid);
    console.log("\nFinal staking status:", {
      status: finalStatus.data.status,
      explanation: finalStatus.data.status_explanation,
      confirmations: finalStatus.data.staking_transaction.depth,
    });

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
      bitcoinNetwork
    );

    const signedUnbondingSlashingPsbt = await signPsbt(
      delegationPayloads.data.unbondingSlashingPsbtHex,
      keyPair,
      bitcoinNetwork
    );

    const signedBabylonAddress = await signMessage(
      delegationPayloads.data.babylonAddress,
      keyPair,
      bitcoinNetwork
    );

    spinner.text = "Building registration transaction";
    const registrationTransaction =
      await stakingApiClient.buildRegistrationTransaction({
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

    const client = await SigningStargateClient.connectWithSigner(
      endpoint,
      wallet,
      {
        registry: createBbnRegistry(),
      }
    );

    const messageBuffer = Buffer.from(
      registrationTransaction.data.transaction,
      "base64"
    );

    const decodedMessage =
      btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);

    const gasWanted = Math.ceil(
      registrationTransaction.data.gas_estimate * 1.5
    );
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
      `estimate transaction fee for ${txMessage.typeUrl}`
    );

    spinner.succeed("Delegation process completed successfully!");
    console.log("\nTransaction details:", {
      txHash: tx.transactionHash,
      height: tx.height,
      gasUsed: tx.gasUsed,
      gasWanted: tx.gasWanted,
    });
  } catch (error) {
    spinner.fail("Delegation process failed");
    console.error("\nError details:", error);
    throw error;
  }
};

delegate();
