import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { AxiosError } from "axios";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";
import { Api } from "./generated/api";
import { apiBaseUrl } from "./helpers/config";

// Initialize the API client
const api = new Api({
  baseUrl: apiBaseUrl,
});

interface Args {
  txid: string;
  verbose: boolean;
}

async function main() {
  // Parse command line arguments
  const argv = (await yargs(hideBin(process.argv))
    .option("txid", {
      alias: "t",
      description: "The transaction ID of the staking transaction to check",
      type: "string",
      demandOption: true,
    })
    .option("verbose", {
      alias: "v",
      description: "Display detailed information",
      type: "boolean",
      default: false,
    })
    .help()
    .alias("help", "h").argv) as Args;

  // Check if API server is running
  await ensureApiHealthy();

  try {
    // Get staking status
    const response = await api.bitcoin.getStakingStatus(argv.txid);

    // Format output
    if (argv.verbose) {
      console.log(JSON.stringify(response, null, 2));
    } else {
      // Simplified output
      const { status, statusExplanation } = response.data.data;
      const { confirmed, depth, broadcasted } = response.data.data.stakingTransaction;

      console.log(
        JSON.stringify(
          {
            txid: argv.txid,
            status,
            statusExplanation,
            confirmed,
            confirmations: depth,
            broadcasted,
          },
          null,
          2,
        ),
      );
    }
  } catch (error: unknown) {
    console.error(
      "Error checking staking status:",
      error instanceof Error ? error.message : String(error),
    );
    if (error instanceof AxiosError) {
      console.error("Response data:", error.response?.data);
    }
    process.exit(1);
  }
}

main().catch(console.error);
