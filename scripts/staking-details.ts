import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { AxiosError } from "axios";
import { payments } from "bitcoinjs-lib";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";
import { Api } from "./generated/api";
import { apiBaseUrl, bitcoinNetwork } from "./helpers/config";
import { getKeyPair } from "./helpers/get-key-pair";

// Initialize the API client
const api = new Api({
  baseUrl: apiBaseUrl,
});

interface Args {
  address?: string;
  verbose: boolean;
  json: boolean;
  status?: string;
  registered?: boolean;
  unregistered?: boolean;
}

async function main() {
  // Parse command line arguments
  const argv = (await yargs(hideBin(process.argv))
    .option("address", {
      alias: "a",
      description:
        "The Bitcoin address to check staking details for (defaults to address from private key)",
      type: "string",
      demandOption: false,
    })
    .option("verbose", {
      alias: "v",
      description: "Display detailed information including all stakes",
      type: "boolean",
      default: false,
    })
    .option("json", {
      alias: "j",
      description: "Output raw JSON response",
      type: "boolean",
      default: false,
    })
    .option("status", {
      alias: "s",
      description: "Filter by status (e.g., 'registration-transaction-confirmed')",
      type: "string",
    })
    .option("registered", {
      alias: "r",
      description: "Show only registered stakes",
      type: "boolean",
      default: false,
    })
    .option("unregistered", {
      alias: "u",
      description: "Show only unregistered stakes",
      type: "boolean",
      default: false,
    })
    .help()
    .alias("help", "h").argv) as Args;

  // Check if API server is running
  await ensureApiHealthy();

  try {
    // Get address from private key if not provided
    let address = argv.address;
    if (!address) {
      const keyPair = getKeyPair(bitcoinNetwork);
      address = payments.p2wpkh({
        pubkey: Buffer.from(keyPair.publicKey),
        network: bitcoinNetwork,
      }).address!;
      console.log(`Using address from private key: ${address}`);
    }

    // Get staking details for the address
    const response = await api.bitcoin.getStakingDetailsByAddress(address);

    // Apply filters
    const filteredData = response.data.data;
    if (argv.status || argv.registered || argv.unregistered) {
      const originalCount = filteredData.stakingDetails.length;

      filteredData.stakingDetails = filteredData.stakingDetails.filter((stake) => {
        // Filter by status
        if (argv.status && stake.status !== argv.status) {
          return false;
        }

        // Filter by registration status
        if (argv.registered && !stake.isRegistered) {
          return false;
        }
        if (argv.unregistered && stake.isRegistered) {
          return false;
        }

        return true;
      });

      // Log filter results
      if (originalCount !== filteredData.stakingDetails.length) {
        console.log(
          `\n🔍 Filtered ${originalCount} stakes to ${filteredData.stakingDetails.length} matching your criteria`,
        );
      }
    }

    // Format output
    if (argv.json) {
      console.log(JSON.stringify({ data: filteredData }, null, 2));
    } else if (argv.verbose) {
      const data = filteredData;

      console.log("\n📊 Staking Summary");
      console.log("================");
      console.log(`Address: ${data.btcAddress}`);
      console.log(`Total Staked: ${data.totalStaked} sats`);
      console.log(`Active Staked: ${data.totalActiveStaked} sats`);
      console.log(`Total Stakes: ${data.stakingDetailsCount}`);
      console.log(`Active Stakes: ${data.activeStakesCount}`);

      if (data.stakingDetails.length > 0) {
        console.log("\n📝 Staking Details");
        console.log("==================");

        data.stakingDetails.forEach((stake, index) => {
          console.log(`\n[${index + 1}] Transaction: ${stake.stakingTxId}`);
          console.log(`    Amount: ${stake.amountSatoshi} sats`);
          console.log(`    Timelock: ${stake.timeLock} blocks`);
          console.log(`    Status: ${stake.status}`);
          console.log(`    Description: ${stake.statusDescription}`);
          console.log(`    Registered: ${stake.isRegistered ? "✅" : "❌"}`);

          if (stake.unbondingTxId) {
            console.log(`    Unbonding TX: ${stake.unbondingTxId}`);
          }
          if (stake.withdrawalTxId) {
            console.log(`    Withdrawal TX: ${stake.withdrawalTxId}`);
          }

          console.log(`    Created: ${new Date(stake.createdAt).toLocaleString()}`);
          console.log(`    Updated: ${new Date(stake.updatedAt).toLocaleString()}`);
        });
      } else {
        console.log("\nNo staking transactions found for this address.");
      }
    } else {
      // Simplified output with table
      const data = filteredData;

      console.log("\n📊 Staking Summary");
      console.log("================");
      console.log(`Address: ${data.btcAddress}`);
      console.log(`Total Staked: ${data.totalStaked.toLocaleString()} sats`);
      console.log(`Active Staked: ${data.totalActiveStaked.toLocaleString()} sats`);
      console.log(`Total Stakes: ${data.stakingDetailsCount}`);
      console.log(`Active Stakes: ${data.activeStakesCount}`);

      if (data.stakingDetails.length > 0) {
        console.log("\n📋 Stakes Overview");
        console.log("==================");

        // Prepare data for table
        const tableData = data.stakingDetails.map((stake, index) => ({
          "#": index + 1,
          "Transaction ID": stake.stakingTxId,
          "Amount (sats)": stake.amountSatoshi.toLocaleString(),
          Status: stake.status,
          Registered: stake.isRegistered ? "✅" : "❌",
          Timelock: `${stake.timeLock} blocks`,
          Created: new Date(stake.createdAt).toLocaleDateString(),
        }));

        console.table(tableData);

        // Add a note about getting more details
        console.log(
          "\n💡 Tip: Use --verbose flag to see detailed status descriptions and transaction history",
        );

        // If filtering resulted in no matches, show available statuses
        if (
          argv.status &&
          data.stakingDetails.length === 0 &&
          response.data.data.stakingDetails.length > 0
        ) {
          const availableStatuses = [
            ...new Set(response.data.data.stakingDetails.map((s) => s.status)),
          ];
          console.log("\n📌 Available statuses for filtering:");
          availableStatuses.forEach((status) => console.log(`   - ${status}`));
        }
      } else {
        console.log("\nNo staking transactions found for this address.");
      }
    }
  } catch (error: unknown) {
    console.error(
      "Error fetching staking details:",
      error instanceof Error ? error.message : String(error),
    );
    if (error instanceof AxiosError) {
      console.error("Response data:", error.response?.data);
    }
    process.exit(1);
  }
}

main().catch(console.error);
