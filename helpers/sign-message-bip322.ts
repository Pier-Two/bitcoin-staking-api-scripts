import { Network } from "bitcoinjs-lib";
import { ECPairInterface } from "ecpair";
import { Signer } from "bip322-js";
import * as bitcoin from "bitcoinjs-lib";

export const signMessageBIP322 = async (
  message: string,
  keyPair: ECPairInterface,
  network: Network,
): Promise<string> => {
  // Convert the private key to WIF format
  const privateKeyWIF = keyPair.toWIF();

  // Get the address based on the network type
  // For BIP322, we need to use the appropriate address type
  // P2WPKH is the most common for modern wallets
  const { address } = bitcoin.payments.p2wpkh({
    pubkey: Buffer.from(keyPair.publicKey),
    network,
  });

  if (!address) {
    throw new Error("Failed to derive address from public key");
  }

  try {
    // Sign the message using BIP322
    const signature = Signer.sign(privateKeyWIF, address, message);

    // The signature is already in base64 format
    return signature;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to sign message with BIP322: ${errorMessage}`);
  }
};

// Optional: Add a verify function for testing
export const verifyMessageBIP322 = async (
  message: string,
  address: string,
  signature: string,
): Promise<boolean> => {
  try {
    const { Verifier } = await import("bip322-js");
    return Verifier.verifySignature(address, message, signature);
  } catch (error) {
    console.error("Failed to verify BIP322 signature:", error);
    return false;
  }
};
