import { networks } from "bitcoinjs-lib";
// Load environment variables
import * as dotenv from "dotenv";

// Load .env file from the current working directory
dotenv.config();

/**
 * Bitcoin network configuration
 */
export const bitcoinNetwork = networks.testnet; // testnet === signet

/**
 * Babylon network configuration
 */
export const babylonChainId = "bbn-test-5";

/**
 * RPC endpoints for various chains
 */
export const rpcEndpoints: Record<string, string> = {
  [babylonChainId]: "https://babylon-testnet-rpc.nodes.guru/",
  // TODO: add mainnet endpoint
};

/**
 * API base URL for Bitcoin staking API
 */
export const apiBaseUrl = process.env.API_BASE_URL || "http://localhost:3000";

export const apiKey =
  process.env.API_KEY ??
  (() => {
    throw new Error("API_KEY environment variable is required");
  })();
