import { makeCosmoshubPath, SigningStargateClient, StdFee } from "@cosmjs/stargate";
import { DirectSecp256k1HdWallet } from "@cosmjs/proto-signing";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { createBbnRegistry } from "./helpers/create-bbn-registry";
import { cosmosMnemonic } from "./helpers/private-keys";
import ora from "ora";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { babylonChainId, rpcEndpoints } from "./helpers/config";
import { handleApiError } from "./helpers/handle-api-error";

interface Arguments {
  message: string;
  gasEstimate: number;
  gasPriceMultiplier: number;
}

// Parse command line arguments
const argv = yargs(hideBin(process.argv))
  .options({
    message: {
      alias: "m",
      describe: "Base64 encoded Cosmos transaction message",
      type: "string",
      demandOption: true,
    },
    gasEstimate: {
      alias: "g",
      describe: "Gas estimate for the transaction",
      type: "number",
      demandOption: true,
    },
    gasPriceMultiplier: {
      alias: "p",
      describe: "Multiplier for gas price (default is 1.5)",
      type: "number",
      default: 1.5,
    },
  })
  .example(
    '$0 --message "CipiYm4xYWhoNzNucG..." --gasEstimate 200000',
    "Sign the provided Cosmos message",
  )
  .example('$0 -m "CipiYm4xYWhoNzNucG..." -g 200000', "Sign with custom gas estimate")
  .help()
  .parseSync() as Arguments;

const { message, gasEstimate, gasPriceMultiplier } = argv;

// Use the cosmosMnemonic from private-keys.ts
const mnemonic = cosmosMnemonic;

(async () => {
  const spinner = ora("Starting transaction signing process").start();

  try {
    spinner.text = "Initializing wallet";
    // Create a wallet from the mnemonic
    const wallet = await DirectSecp256k1HdWallet.fromMnemonic(mnemonic, {
      prefix: "bbn", // address prefix
      hdPaths: [makeCosmoshubPath(0)], // m/44'/118'/0'/0/0
    });

    // Get the first account from the wallet
    const [firstAccount] = await wallet.getAccounts();
    spinner.succeed(`Wallet initialized with address: ${firstAccount.address}`);

    spinner.start("Connecting to Babylon network");
    // Get the endpoint
    const endpoint = rpcEndpoints[babylonChainId];
    if (!endpoint) {
      throw new Error(`No RPC endpoint found for chain ${babylonChainId}`);
    }

    const client = await SigningStargateClient.connectWithSigner(endpoint, wallet, {
      registry: createBbnRegistry(),
    });
    spinner.succeed("Connected to Babylon network");

    spinner.start("Processing transaction message");
    const messageBuffer = Buffer.from(message, "base64");

    // Decode the message
    const decodedMessage = btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);
    spinner.succeed("Message decoded successfully");

    const gasWanted = Math.ceil(gasEstimate * gasPriceMultiplier);
    const fee: StdFee = {
      amount: [{ denom: "ubbn", amount: (gasWanted * 0.002).toFixed(0) }],
      gas: gasWanted.toString(),
    };

    // Create a proper transaction message
    const txMessage = {
      typeUrl: "/babylon.btcstaking.v1.MsgCreateBTCDelegation",
      value: decodedMessage,
    };

    spinner.start("Broadcasting transaction");
    // Use signAndBroadcast which will handle the message encoding through the registry
    const tx = await client.signAndBroadcast(
      firstAccount.address,
      [txMessage],
      fee,
      `estimate transaction fee for ${txMessage.typeUrl}`,
    );

    spinner.succeed("Transaction broadcasted successfully");
    console.log("\nTransaction details:", {
      txHash: tx.transactionHash,
      height: tx.height,
      gasUsed: tx.gasUsed,
      gasWanted: tx.gasWanted,
    });
  } catch (error: unknown) {
    spinner.fail("Transaction signing process failed");
    await handleApiError(error, "signing Cosmos transaction");
  }
})();
