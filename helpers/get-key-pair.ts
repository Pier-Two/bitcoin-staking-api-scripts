import { ECPairFactory } from "ecpair";
import * as ecc from "tiny-secp256k1";
import { Network } from "bitcoinjs-lib";
import { btcPrivateKeyWIF } from "./private-keys";
import { bitcoinNetwork } from "./config";

/**
 * Get a Bitcoin key pair from the private key WIF
 * @param network The Bitcoin network to use (defaults to the network defined in config)
 * @returns The ECPair key pair object
 */
export const getKeyPair = (network: Network = bitcoinNetwork) => {
  const ECPair = ECPairFactory(ecc);
  return ECPair.fromWIF(btcPrivateKeyWIF, network);
};
