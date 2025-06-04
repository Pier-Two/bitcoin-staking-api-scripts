import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { AxiosError } from "axios";
import { payments } from "bitcoinjs-lib";
import { ensureApiHealthy } from "./helpers/ensure-api-healthy";
import { Api, StakingDetailDto } from "./generated/api";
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
  available?: boolean;
  unavailable?: boolean;
  pageSize?: number;
  allPages: boolean;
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
    .option("available", {
      description: "Show only available stakes (active and status is ACTIVE)",
      type: "boolean",
      default: false,
    })
    .option("unavailable", {
      description: "Show only unavailable stakes",
      type: "boolean",
      default: false,
    })
    .option("pageSize", {
      alias: "p",
      description: "Number of results per page (default: 20)",
      type: "number",
      default: 20,
    })
    .option("allPages", {
      description: "Fetch all pages of results (default: true)",
      type: "boolean",
      default: true,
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

    // Fetch staking details with pagination
    let allStakingDetails: StakingDetailDto[] = [];
    let totalStaked = 0;
    let totalActiveStaked = 0;
    let stakingDetailsCount = 0;
    let activeStakesCount = 0;
    let btcAddress = address;
    let currentPage = 1;
    let hasMorePages = true;

    // If not fetching all pages, just get the first page
    if (!argv.allPages) {
      const response = await api.bitcoin.getStakingDetailsByAddress(address, {
        pageSize: argv.pageSize,
        pageNumber: 1,
      });
      allStakingDetails = response.data.data.stakingDetails;
      totalStaked = response.data.data.totalStaked;
      totalActiveStaked = response.data.data.totalActiveStaked;
      stakingDetailsCount = response.data.data.stakingDetailsCount;
      activeStakesCount = response.data.data.activeStakesCount;
      btcAddress = response.data.data.btcAddress;

      if (response.data.pagination.totalCount > argv.pageSize!) {
        console.log(
          `\n📄 Showing page 1 of ${Math.ceil(response.data.pagination.totalCount / argv.pageSize!)} (${response.data.pagination.totalCount} total stakes)`,
        );
        console.log("   Use --allPages=true to fetch all results");
      }
    } else {
      // Fetch all pages
      while (hasMorePages) {
        const response = await api.bitcoin.getStakingDetailsByAddress(address, {
          pageSize: argv.pageSize,
          pageNumber: currentPage,
        });

        if (currentPage === 1) {
          // Store aggregate data from first response
          totalStaked = response.data.data.totalStaked;
          totalActiveStaked = response.data.data.totalActiveStaked;
          stakingDetailsCount = response.data.data.stakingDetailsCount;
          activeStakesCount = response.data.data.activeStakesCount;
          btcAddress = response.data.data.btcAddress;
        }

        allStakingDetails.push(...response.data.data.stakingDetails);

        const totalPages = Math.ceil(response.data.pagination.totalCount / argv.pageSize!);

        if (totalPages > 1 && currentPage === 1) {
          console.log(`\n📄 Fetching ${totalPages} pages of results...`);
        }

        if (currentPage < totalPages) {
          currentPage++;
        } else {
          hasMorePages = false;
        }
      }
    }

    // Create the combined data structure
    const filteredData = {
      btcAddress,
      totalStaked,
      totalActiveStaked,
      stakingDetailsCount,
      activeStakesCount,
      stakingDetails: allStakingDetails,
    };
    if (argv.status || argv.registered || argv.unregistered || argv.available || argv.unavailable) {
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

        // Filter by availability
        if (argv.available && !stake.isAvailable) {
          return false;
        }
        if (argv.unavailable && stake.isAvailable) {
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

        data.stakingDetails.forEach((stake) => {
          console.log(`\nTransaction: ${stake.stakingTxId}`);
          console.log(`    Amount: ${stake.amountSatoshi} sats`);
          console.log(`    Timelock: ${stake.timeLock} blocks`);
          console.log(`    Status: ${stake.status}`);
          console.log(`    Description: ${stake.statusDescription}`);
          console.log(`    Registered: ${stake.isRegistered ? "✅" : "❌"}`);
          console.log(`    Created: ${stake.createdAt ? new Date(stake.createdAt).toLocaleString() : "N/A"}`);

          // Show delegation status if available
          if (stake.delegationActive !== undefined || stake.delegationStatus !== undefined) {
            console.log(`    Delegation Active: ${stake.delegationActive ? "✅" : "❌"}`);
            console.log(`    Delegation Status: ${stake.delegationStatus || "N/A"}`);
            console.log(`    Available: ${stake.isAvailable ? "✅" : "❌"}`);
          }

          if (stake.unbondingTxId) {
            console.log(`    Unbonding TX: ${stake.unbondingTxId}`);
          }
          if (stake.withdrawalTxId) {
            console.log(`    Withdrawal TX: ${stake.withdrawalTxId}`);
          }

          if (stake.updatedAt) {
            console.log(`    Updated: ${new Date(stake.updatedAt).toLocaleString()}`);
          }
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

        // Prepare data for table with abbreviated transaction IDs
        const tableData = data.stakingDetails.map((stake) => ({
          "TX ID": stake.stakingTxId,
          Amount: stake.amountSatoshi.toLocaleString(),
          Status: stake.status,
          Reg: stake.isRegistered ? "✅" : "❌",
          Active: stake.delegationActive ? "✅" : stake.delegationActive === false ? "❌" : "-",
          DStatus: stake.delegationStatus || "-",
          Avail: stake.isAvailable ? "✅" : stake.isAvailable === false ? "❌" : "-",
          Type: stake.registrationType || "post",
          PreStake: stake.preStakeStatus ? stake.preStakeStatus.charAt(0).toUpperCase() : "-",
          Timelock: stake.timeLock,
          Created: stake.createdAt ? new Date(stake.createdAt).toLocaleString() : "-",
        }));

        console.table(tableData);

        // Add a note about getting more details
        console.log(
          "\n💡 Tip: Use --verbose flag to see detailed status descriptions and transaction history",
        );

        // If filtering resulted in no matches, show available statuses
        if (argv.status && data.stakingDetails.length === 0 && allStakingDetails.length > 0) {
          const availableStatuses = [...new Set(allStakingDetails.map((s) => s.status))];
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
