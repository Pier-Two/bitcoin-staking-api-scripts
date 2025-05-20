import { Network, payments } from "bitcoinjs-lib";
import * as bitcoinMessage from "bitcoinjs-message";
import { ECPairInterface } from "ecpair";

export const signMessage = async (
  message: string,
  keyPair: ECPairInterface,
  network: Network
) => {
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
