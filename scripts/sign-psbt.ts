import { Psbt, networks } from "bitcoinjs-lib";
import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import mempoolJS from "@mempool/mempool.js";
import { btcPrivateKeyWIF } from "./private-keys";
import ora from "ora";

/**
 * Config
 */
const psbtHex =
  "70736274ff01005e02000000016a5717182426ec88c00da400d9dd4b7883dafe29c601d5bccd62bc73464f34e70000000000ffffffff0180bb000000000000225120640a777d392a597dc2d601c04492ccfb192e4e389011e7f7cd0f5219761a049f000000000001012b50c3000000000000225120d8a8d8a317a9977f39f90fa913ca5db7f81827439eda5cb796be1578a5968ebe6215c150929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac07af400d7c33cc90644578d84d21c3825e14238e1460717a75391f96af5348dccf9b8f1cb44f1ccfad600b5414af9c5dd76c6ab2004c6d689ded3089c447c3c1cfd5701209e21c0237d55006356c9ec90f937af2c4b5dc693e5ca4c2d4a0dfe76502fd6d3ad200aee0509b16db71c999238a4827db945526859b13c95487ab46725357c9a9f25ac20113c3a32a9d320b72190a04a020a0db3976ef36972673258e9a38a364f3dc3b0ba2017921cf156ccb4e73d428f996ed11b245313e37e27c978ac4d2cc21eca4672e4ba203bb93dfc8b61887d771f3630e9a63e97cbafcfcc78556a474df83a31a0ef899cba2040afaf47c4ffa56de86410d8e47baa2bb6f04b604f4ea24323737ddc3fe092dfba2079a71ffd71c503ef2e2f91bccfc8fcda7946f4653cef0d9f3dde20795ef3b9f0ba20d21faf78c6751a0d38e6bd8028b907ff07e9a869a43fc837d6b3f8dff6119a36ba20f5199efae3f28bb82476163a7e458c7ad445d9bffb0682d10d3bdb2cb41f8e8eba20fa9d882d45f4060bdb8042183828cd87544f1ea997380e586cab77d5fd698737ba569cc001172050929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac00000";
const privateKeyWIF = btcPrivateKeyWIF;
const network = networks.testnet; // testnet === signet
const broadcast = true;

const broadcastTx = async (txHex: string) => {
  const spinner = ora("Broadcasting transaction").start();
  try {
    const {
      bitcoin: { transactions },
    } = mempoolJS({
      hostname: "mempool.space",
      network: "signet",
    });

    const txid = await transactions.postTx({ txhex: txHex });
    spinner.succeed(`Transaction broadcasted successfully`);
    console.log("\nTransaction details:", {
      txid,
      hex: txHex.slice(0, 64) + "...", // Show first 32 bytes of hex
    });
    return txid;
  } catch (error) {
    spinner.fail("Failed to broadcast transaction");
    throw error;
  }
};

(async () => {
  const spinner = ora("Starting PSBT signing process").start();

  try {
    spinner.text = "Initializing PSBT";
    // Initialize the PSBT
    const psbt = Psbt.fromHex(psbtHex);

    spinner.text = "Initializing key pair";
    // Create ECPair from WIF private key
    const ECPair = ECPairFactory(ecc);
    const keyPair = ECPair.fromWIF(privateKeyWIF, network);

    spinner.text = "Signing PSBT inputs";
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

    spinner.text = "Finalizing PSBT";
    // Finalize all inputs
    psbt.finalizeAllInputs();

    const txHex = psbt.extractTransaction().toHex();
    spinner.succeed("PSBT signed and finalized successfully");

    console.log("\nTransaction details:", {
      psbtHex: psbt.toHex().slice(0, 64) + "...", // Show first 32 bytes of PSBT hex
      txHex: txHex.slice(0, 64) + "...", // Show first 32 bytes of transaction hex
    });

    if (broadcast) {
      await broadcastTx(txHex);
    } else {
      console.log("\nTransaction not broadcasted (broadcast = false)");
    }
  } catch (error) {
    spinner.fail("PSBT signing process failed");
    console.error("\nError details:", error);
    throw error;
  }
})();
