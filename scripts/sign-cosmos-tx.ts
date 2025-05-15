import {
  makeCosmoshubPath,
  SigningStargateClient,
  StdFee,
} from "@cosmjs/stargate";
import { DirectSecp256k1HdWallet } from "@cosmjs/proto-signing";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { createBbnRegistry } from "./create-bbn-registry";
import { cosmosMnemonic } from "./private-keys";
import ora from "ora";

/**
 * Config
 */
const mnemonic = cosmosMnemonic;
const chainId = "bbn-test-5";

const message =
  "CipiYm4xYWhoNzNucGY1YWV2dzB0Z251dHcyc2FjMmdkbDBrZ2p3NzAyZ20SRQgCEkEgYuhDJezbno4IQrhKaZoBchq/cqC5mtLhUsIV7o9ZZAw/NxcVl3O8mOvNXSjjvxbIeBEc7dFBgziJNJJeu2TMyhogniHAI31VAGNWyeyQ+TevLEtdxpPlykwtSg3+dlAv1tMiIGK99H3NV2E8N+428Kr6RoIG5K/6LZ1k9VeGvlT+GYBAKJBOMNCGAzrrAQIAAAAAAQEIEZJALFXj9HZu+RxlXpA3tylFJQghu4wjRfgWCTK7+kYGAAAA/////wJQwwAAAAAAACJRINio2KMXqZd/OfkPqRPKXbf4GCdDntpct5a+FXillo6++b4AAAAAAAAWABSmfNR8VxJnUnL67oTftaosBTmZDgJIMEUCIQCClQwTfrtitWamg+Q1uOypyxqlI2fM/OrMBcL2xuHOhQIgY6NXduBUYC8lIilBc+BAz7xmKT355m/Pjt+68Gv8Y0cBIQOeIcAjfVUAY1bJ7JD5N68sS13Gk+XKTC1KDf52UC/W0wAAAABCiQIKJAgbEiC3x6qnbAnUdaHSXessNzGgA0Q11ihde6T8W1MiCwAAABLgARBbT7M8or0SqU76jvIyZGH35oninQU8fOEjZsvliaqDzJY/uFDp/9BtrjMxrCvLUqvsdb4lOBj+Mh6A9vI9x2fq0lh33YEILDrvCShUWR0e0OnGX7sqAVdQeRobHZ/R6Ii7MZbRLtJJIMPBiMYPsDYNeYVBsj5ggsc1jA0hDzymtGKFUy/uHw2RimtbMPkzATR3PREShzkb9nD6hOhei+nKL8yFkHmLU1RA2kufxwz6n8SsQCOyjcDnWZwevc7H43J/hRJBIKm3QsCg/ZYdwJbToSLOqE739W+a6LEIMZXiSn0CAAAAAWpXFxgkJuyIwA2kANndS3iD2v4pxgHVvM1ivHNGTzTnAAAAAAD/////AsQJAAAAAAAAFgAUW+EmJNCKK0JAldfAciHDNFDRS/EcogAAAAAAACJRIJ1t5dCX6TtaCf3U6a0LS+LWb6bPOsAnDNZ9lW/lI30iAAAAAFJAzVEneUSuUMn/OGx5b2HgA8uU5jd1viYmsXDoI45LfhjkjTFUr4k9qk2SLSeVvkaKmMusP7pKY20L7A4QZcd+DljwB2JeAgAAAAFqVxcYJCbsiMANpADZ3Ut4g9r+KcYB1bzNYrxzRk805wAAAAAA/////wGAuwAAAAAAACJRIGQKd305Kll9wtYBwESSzPsZLk44kBHn980PUhl2GgSfAAAAAGiA9wJyfQIAAAABeuIYQtwAOYamNvYXGb1mcDWheQk9vOfxSc/4P88St9wAAAAAAP////8CYAkAAAAAAAAWABRb4SYk0IorQkCV18ByIcM0UNFL8bCaAAAAAAAAIlEgnW3l0JfpO1oJ/dTprQtL4tZvps86wCcM1n2Vb+UjfSIAAAAAekBsLYWDGgGB2llc2p9EhJ3uSGJH6K689a15Je3/Bu0iurdiyvOBK6JewmJwhPO2AGVpYqItoorhVFErVgHQETUU";

const gasEstimate = 119597;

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
    // Hardcoded RPC endpoints for common chains
    const rpcEndpoints: Record<string, string> = {
      "bbn-test-5": "https://babylon-testnet-rpc.nodes.guru/",
      // TODO: add mainnet endpoint
    };

    // Get the endpoint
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
    spinner.succeed("Connected to Babylon network");

    spinner.start("Processing transaction message");
    const messageBuffer = Buffer.from(message, "base64");

    // Decode the message
    const decodedMessage =
      btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);
    spinner.succeed("Message decoded successfully");

    const gasWanted = Math.ceil(gasEstimate * 1.5);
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
      `estimate transaction fee for ${txMessage.typeUrl}`
    );

    spinner.succeed("Transaction broadcasted successfully");
    console.log("\nTransaction details:", {
      txHash: tx.transactionHash,
      height: tx.height,
      gasUsed: tx.gasUsed,
      gasWanted: tx.gasWanted,
    });
  } catch (error) {
    spinner.fail("Transaction signing process failed");
    console.error("\nError details:", error);
    throw error;
  }
})();
