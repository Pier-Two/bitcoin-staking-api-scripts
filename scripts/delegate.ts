import axios, { AxiosError } from "axios";
import { address, networks, payments, Psbt } from "bitcoinjs-lib";
import ECPairFactory, { ECPairAPI, ECPairInterface } from "ecpair";
import { btcPrivateKeyWIF, cosmosMnemonic } from "./private-keys";
import * as ecc from "tiny-secp256k1";
import * as bitcoinMessage from "bitcoinjs-message";
import ora from "ora";

import mempoolJS from "@mempool/mempool.js";
import {
  DirectSecp256k1HdWallet,
  makeCosmoshubPath,
} from "@cosmjs/proto-signing";
import { SigningStargateClient, StdFee } from "@cosmjs/stargate";
import { createBbnRegistry } from "./create-bbn-registry";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";

const stakingApi = axios.create({
  baseURL: "http://localhost:3000",
});

// Hardcoded RPC endpoints for common chains
const rpcEndpoints: Record<string, string> = {
  "bbn-test-5": "https://babylon-testnet-rpc.nodes.guru/",
  // TODO: add mainnet endpoint
};

const params = {
  amount_satoshi: 50000,
  time_lock: 10000,
  auto_fund: true,
};

const network = networks.testnet; // testnet === signet
const chainId = "bbn-test-5";

/**
 * Represents the status of a staking transaction
 */
type StakingStatus =
  | "staking-transaction-broadcasted"
  | "staking-transaction-confirmed"
  | "delegation-active"
  | "unbonding"
  | "unbonded";

/**
 * Represents the details of a staking transaction
 */
interface StakingTransaction {
  /** The transaction ID of the staking transaction */
  txid: string;
  /** Whether the transaction has been confirmed on the blockchain */
  confirmed: boolean;
  /** The number of confirmations the transaction has */
  depth: number;
  /** Whether the transaction has been broadcasted to the network */
  broadcasted: boolean;
}

/**
 * Represents the delegation information (null when not yet delegated)
 */
interface DelegationInfo {
  // Add delegation info properties when they become available
  // This is currently null in the example
}

/**
 * Represents the unbonding transaction (null when not unbonding)
 */
interface UnbondingTransaction {
  // Add unbonding transaction properties when they become available
  // This is currently null in the example
}

/**
 * Represents the complete staking status response
 */
interface StakingStatusResponse {
  data: {
    /** The current status of the staking process */
    status: StakingStatus;
    /** A human-readable explanation of the current status */
    status_explanation: string;
    /** Details about the staking transaction */
    staking_transaction: StakingTransaction;
    /** Information about the delegation, if active */
    delegation_info: DelegationInfo | null;
    /** Information about the unbonding transaction, if in progress */
    unbonding_transaction: UnbondingTransaction | null;
  };
}

const signPsbt = async (psbtHex: string, keyPair: ECPairInterface) => {
  const psbt = Psbt.fromHex(psbtHex);

  // sign all the inputs
  psbt.signAllInputs({
    publicKey: Buffer.from(keyPair.publicKey),
    sign: (input: any) => {
      return Buffer.from(keyPair.sign(input));
    },
    signSchnorr: (input: any) => {
      return Buffer.from(keyPair.signSchnorr(input));
    },
    network,
  });

  // finalize all the inputs
  psbt.finalizeAllInputs();

  return psbt;
};

const signMessage = async (message: string, keyPair: ECPairInterface) => {
  // Sign the message
  const signature = bitcoinMessage.sign(
    message,
    Buffer.from(keyPair.privateKey!),
    keyPair.compressed
  );
  const signatureBase64 = signature.toString("base64");

  // Get the address for verification
  const { address } = payments.p2pkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });

  // Verify the signature
  const isValid = bitcoinMessage.verify(message, address!, signatureBase64);

  if (!isValid) {
    throw new Error("Invalid signature");
  }

  return signatureBase64;
};

const broadcastTx = async (txHex: string) => {
  const {
    bitcoin: { transactions },
  } = mempoolJS({
    hostname: "mempool.space",
    network: "signet",
  });

  try {
    const txid = (await transactions.postTx({ txhex: txHex })) as string;
    return txid;
  } catch (error) {
    throw new Error(error?.response?.data ?? "Failed to broadcast transaction");
  }
};

const getStakingStatus = async (
  txid: string
): Promise<StakingStatusResponse> => {
  const spinner = ora("Checking staking status").start();
  try {
    const response = await stakingApi.get<StakingStatusResponse>(
      `/bitcoin/staking-status/${txid}`
    );
    spinner.succeed("Staking status retrieved");
    return response.data;
  } catch (error) {
    spinner.fail("Failed to get staking status");
    throw error;
  }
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
    const status = await getStakingStatus(txid);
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
    // Create ECPair from WIF private key
    const ECPair = ECPairFactory(ecc);
    const keyPair = ECPair.fromWIF(btcPrivateKeyWIF, network);

    spinner.text = "Building staking transaction";
    const response = await stakingApi.post<{
      data: {
        unsigned_staking_tx: string;
      };
    }>("/bitcoin/build-staking-transaction", {
      ...params,
      public_key: Buffer.from(keyPair.publicKey).toString("hex"),
      staking_address: payments.p2wpkh({
        pubkey: Buffer.from(keyPair.publicKey),
        network,
      }).address!,
    });

    spinner.text = "Signing transaction";
    const signedPsbt = await signPsbt(
      response.data.data.unsigned_staking_tx,
      keyPair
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

    const delegationPayloads = await stakingApi.post<{
      data: {
        slashingPsbtHex: string;
        unbondingSlashingPsbtHex: string;
        babylonAddress: string;
      };
    }>("/bitcoin/delegation-payloads", {
      staking_tx_id: txid,
      babylon_address: firstAccount.address,
    });

    spinner.text = "Signing delegation payloads";
    const signedSlashingPsbt = await signPsbt(
      delegationPayloads.data.data.slashingPsbtHex,
      keyPair
    );

    const signedUnbondingSlashingPsbt = await signPsbt(
      delegationPayloads.data.data.unbondingSlashingPsbtHex,
      keyPair
    );

    const signedBabylonAddress = await signMessage(
      delegationPayloads.data.data.babylonAddress,
      keyPair
    );

    spinner.text = "Building registration transaction";
    const registrationTransaction = await stakingApi.post<{
      data: {
        transaction: string;
        gas_estimate: number;
      };
    }>("/bitcoin/build-registration-transaction", {
      staking_tx_id: txid,
      signed_payloads: {
        slashing_psbt_hex: signedSlashingPsbt.toHex(),
        unbonding_slashing_psbt_hex: signedUnbondingSlashingPsbt.toHex(),
        babylon_address: signedBabylonAddress,
      },
    });

    spinner.text = "Connecting to Babylon network";
    const endpoint = rpcEndpoints[chainId];
    if (!endpoint) {
      throw new Error(`No RPC endpoint found for chain ${chainId}`);
    }

    const client = await SigningStargateClient.connectWithSigner(
      endpoint,
      wallet,
      {
        registry: createBbnRegistry(),
      }
    );

    const messageBuffer = Buffer.from(
      registrationTransaction.data.data.transaction,
      "base64"
    );

    const decodedMessage =
      btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);

    const gasWanted = Math.ceil(
      registrationTransaction.data.data.gas_estimate * 1.5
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
