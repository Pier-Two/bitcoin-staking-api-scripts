// Load environment variables
import * as dotenv from "dotenv";

// Load .env file from the current working directory
dotenv.config();

// Validate required environment variables
const requiredVars = ["BTC_PRIVATE_KEY_WIF", "COSMOS_MNEMONIC"];
const missingVars = requiredVars.filter((varName) => !process.env[varName]);
if (missingVars.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingVars.join(", ")}. ` +
      "Please check your .env file.",
  );
}

export const btcPrivateKeyWIF = process.env.BTC_PRIVATE_KEY_WIF || "";
export const cosmosMnemonic = process.env.COSMOS_MNEMONIC || "";
