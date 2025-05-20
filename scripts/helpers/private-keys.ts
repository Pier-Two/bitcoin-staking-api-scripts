import "./load-env";
import { validateEnvironment } from "./load-env";

// Validate that all required environment variables are set
validateEnvironment();

export const btcPrivateKeyWIF = process.env.BTC_PRIVATE_KEY_WIF || "";

export const cosmosMnemonic = process.env.COSMOS_MNEMONIC || "";
