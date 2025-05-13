import { Psbt, networks } from "bitcoinjs-lib";
import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import mempoolJS from "@mempool/mempool.js";

/**
 * Config
 */
const psbtHex =
  "70736274ff01007d0200000001081192402c55e3f4766ef91c655e9037b72945250821bb8c2345f8160932bbfa4606000000ffffffff0250c3000000000000225120d8a8d8a317a9977f39f90fa913ca5db7f81827439eda5cb796be1578a5968ebef9be000000000000160014a67cd47c5712675272faee84dfb5aa2c0539990e000000000001011fbb88010000000000160014a67cd47c5712675272faee84dfb5aa2c0539990e000000";
const privateKeyWIF = "cTYJwgT56pto433Pnpkg2Fiver7pGdcpzibYkavXfByCNUzscTyp";
const network = networks.testnet; // testnet === signet
const broadcast = true;

const broadcastTx = async (txHex: string) => {
  const {
    bitcoin: { transactions },
  } = mempoolJS({
    hostname: "mempool.space",
    network: "signet",
  });

  const txid = await transactions.postTx({ txhex: txHex });
  console.log("Transaction ID:", txid);
};

(async () => {
  try {
    // Initialize the PSBT
    const psbt = Psbt.fromHex(psbtHex);

    // Create ECPair from WIF private key
    const ECPair = ECPairFactory(ecc);
    const keyPair = ECPair.fromWIF(privateKeyWIF, network);

    // Sign all inputs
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

    // Finalize all inputs
    psbt.finalizeAllInputs();

    // Log the transaction ID and hex
    console.log("Transaction Hex:", psbt.toHex());

    if (broadcast) {
      await broadcastTx(psbt.extractTransaction().toHex());
    }
  } catch (error) {
    console.error("Error signing PSBT:", error);
  }
})();
