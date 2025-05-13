import {
  makeCosmoshubPath,
  SigningStargateClient,
  StdFee,
} from "@cosmjs/stargate";
import { DirectSecp256k1HdWallet } from "@cosmjs/proto-signing";
import { btcstakingtx } from "@babylonlabs-io/babylon-proto-ts";
import { createBbnRegistry } from "./createBbnRegistry";

/**
 * Config
 */
const mnemonic =
  "fit sudden friend box join panic soul limit lawn torch movie poet";
const chainId = "bbn-test-5";

const message =
  "CipiYm4xYWhoNzNucGY1YWV2dzB0Z251dHcyc2FjMmdkbDBrZ2p3NzAyZ20SRQgCEkEgYuhDJezbno4IQrhKaZoBchq/cqC5mtLhUsIV7o9ZZAw/NxcVl3O8mOvNXSjjvxbIeBEc7dFBgziJNJJeu2TMyhogniHAI31VAGNWyeyQ+TevLEtdxpPlykwtSg3+dlAv1tMiIGK99H3NV2E8N+428Kr6RoIG5K/6LZ1k9VeGvlT+GYBAKJBOMNCGAzqUBAIAAAAAAQPShP0GEm/lm+TNvsaUowTWYX6FVb1YHs6dhAW+MugJPQEAAAAA/////4EbcscLN4zpVL7gPwDNLpVLJuDWZs4/q7cg7m6bsYHKAQAAAAD/////uBHZWctn6PCakvHykk1q2lw8BpjTM+8y6tdgSwvLH7QBAAAAAP////8CUMMAAAAAAAAiUSDYqNijF6mXfzn5D6kTyl23+BgnQ57aXLeWvhV4pZaOvhQPAAAAAAAAFgAUpnzUfFcSZ1Jy+u6E37WqLAU5mQ4CSDBFAiEApoXDlssoXOzica3o5CQeevn+/Z3iA/Jggw/ayNJu20ACIGaFi2HU9K1gpXsZDPqcFVIVvS3HtigOa2mqVpu9rl9VASEDniHAI31VAGNWyeyQ+TevLEtdxpPlykwtSg3+dlAv1tMCRzBEAiA7YSz+uuBzF59Wn43J8KRiM3bKCtQR6cqwvFElMXk7gAIgb3crdS9rMX2e8wK9s0pUGf7+FaKSO7GGhwVWf4F099wBIQOeIcAjfVUAY1bJ7JD5N68sS13Gk+XKTC1KDf52UC/W0wJIMEUCIQDcDsKjrHxP8fACdftNddRWVtqBijEJtDrk8HJn8fZbTwIgZhOVu+bc1x6Vu/2VaFpSPQmNEqNLRobnC2xWe6UTXTMBIQOeIcAjfVUAY1bJ7JD5N68sS13Gk+XKTC1KDf52UC/W0wAAAABCiQIKJAgaEiCcNP5eT/MbXZnbGEKnOpHQ1iHi44mt7nCTdpOvBQAAABLgAS6AN2V8TaZphAXYuDMbvmFk0EltqXnrKnvCY23G053O6eJYIUFKWIeyarO1FzwIWJgqrRyFBbCK/XBMiJcpL4wtp3itKC/ErsO/oNOrR4eZrwcMRxq5q7gT+fANWE0R2qOs4vKozIRcx+g0k9VcJzSuuwfrdDEFoNeEJbDD/Ggn3gVEC5OEAiT/q3GdX72uy7HtVVQJysb8hiOwXdpbpYc7BIwttL0QYsX1lt34DlGg5PdcC+hr/CQESesfkSjBxU/6kv+UFHYHU2mGfgiZL3zYAZ1vEx1C2m3/EMwZvNlnSn0CAAAAAaRF3STMFuDhkNbELw0YjFyzm+0uUytf5GlGyyBVSJKlAAAAAAD/////AsQJAAAAAAAAFgAUW+EmJNCKK0JAldfAciHDNFDRS/EcogAAAAAAACJRIJ1t5dCX6TtaCf3U6a0LS+LWb6bPOsAnDNZ9lW/lI30iAAAAAFJA2TYPyiZXuQf8yt4euz2IMgi4ECVeZOKcTZuOr7RVnieJdD4LeihiTZDIDUr73MNeN/xtiknIVzlqYpyIiauwbFjwB2JeAgAAAAGkRd0kzBbg4ZDWxC8NGIxcs5vtLlMrX+RpRssgVUiSpQAAAAAA/////wGAuwAAAAAAACJRIGQKd305Kll9wtYBwESSzPsZLk44kBHn980PUhl2GgSfAAAAAGiA9wJyfQIAAAABt9QNZbGHtrHxU3+Uk/PIBeqwCaY/Yz3OoXzDUcn4uooAAAAAAP////8CYAkAAAAAAAAWABRb4SYk0IorQkCV18ByIcM0UNFL8bCaAAAAAAAAIlEgnW3l0JfpO1oJ/dTprQtL4tZvps86wCcM1n2Vb+UjfSIAAAAAekDy7WyNXc0RS0QXA6pbOhmd5jiAwuy4UvpgpKYbbRJD1DrQ+dDQG2gmQ1Nt01o3vCjw5BmJCDffDMsMpMg2BULT";

const gasEstimate = 119597;

(async () => {
  try {
    // Create a wallet from the mnemonic
    const wallet = await DirectSecp256k1HdWallet.fromMnemonic(mnemonic, {
      prefix: "bbn", // address prefix
      hdPaths: [makeCosmoshubPath(0)], // m/44'/118'/0'/0/0
    });

    // Get the first account from the wallet
    const [firstAccount] = await wallet.getAccounts();
    console.log("Account address:", firstAccount.address);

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

    const messageBuffer = Buffer.from(message, "base64");

    // Decode the message
    const decodedMessage =
      btcstakingtx.MsgCreateBTCDelegation.decode(messageBuffer);
    console.log("Decoded message:", decodedMessage);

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

    // Use signAndBroadcast which will handle the message encoding through the registry
    const tx = await client.signAndBroadcast(
      firstAccount.address,
      [txMessage],
      fee,
      `estimate transaction fee for ${txMessage.typeUrl}`
    );

    console.log("Transaction sent:", tx);
  } catch (error) {
    console.error("Error:", error);
  }
})();
