import { Network, Psbt } from "bitcoinjs-lib";
import { ECPairInterface } from "ecpair";

export const signPsbt = async (
  psbtHex: string,
  keyPair: ECPairInterface,
  network: Network
) => {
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
