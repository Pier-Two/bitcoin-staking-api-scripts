import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
// @ts-ignore
import * as bitcoinMessage from "bitcoinjs-message";
import * as bitcoin from "bitcoinjs-lib";

/**
 * Config
 */
const message = "Hello, world!";
const privateKeyWIF = "cTYJwgT56pto433Pnpkg2Fiver7pGdcpzibYkavXfByCNUzscTyp";
const network = bitcoin.networks.testnet; // testnet === signet

(async () => {
  try {
    // Create ECPair from WIF private key
    const ECPair = ECPairFactory(ecc);
    const keyPair = ECPair.fromWIF(privateKeyWIF, network);

    // Sign the message
    const signature = bitcoinMessage.sign(
      message,
      keyPair.privateKey!,
      keyPair.compressed
    );
    const signatureBase64 = signature.toString("base64");

    // Get the address for verification
    const { address } = bitcoin.payments.p2pkh({
      pubkey: Buffer.from(keyPair.publicKey),
      network: bitcoin.networks.testnet,
    });

    // Verify the signature
    const isValid = bitcoinMessage.verify(message, address!, signatureBase64);

    console.log("Message:", message);
    console.log("Address:", address);
    console.log("Signature (base64):", signatureBase64);
    console.log("Signature valid:", isValid);
  } catch (error) {
    console.error("Error signing message:", error);
  }
})();
