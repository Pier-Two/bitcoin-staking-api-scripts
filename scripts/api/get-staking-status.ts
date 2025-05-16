import ora from "ora";
import { stakingApi } from "./staking-api";

/**
 * Represents the status of a staking transaction
 */
type StakingStatus =
  | "staking-transaction-broadcasted"
  | "staking-transaction-confirmed"
  | "delegation-active"
  | "unbonding"
  | "unbonded";

/**
 * Represents the details of a staking transaction
 */
interface StakingTransaction {
  /** The transaction ID of the staking transaction */
  txid: string;
  /** Whether the transaction has been confirmed on the blockchain */
  confirmed: boolean;
  /** The number of confirmations the transaction has */
  depth: number;
  /** Whether the transaction has been broadcasted to the network */
  broadcasted: boolean;
}

/**
 * Represents the delegation information (null when not yet delegated)
 */
interface DelegationInfo {
  // Add delegation info properties when they become available
  // This is currently null in the example
}

/**
 * Represents the unbonding transaction (null when not unbonding)
 */
interface UnbondingTransaction {
  // Add unbonding transaction properties when they become available
  // This is currently null in the example
}

/**
 * Represents the complete staking status response
 */
export interface StakingStatusResponse {
  data: {
    /** The current status of the staking process */
    status: StakingStatus;
    /** A human-readable explanation of the current status */
    status_explanation: string;
    /** Details about the staking transaction */
    staking_transaction: StakingTransaction;
    /** Information about the delegation, if active */
    delegation_info: DelegationInfo | null;
    /** Information about the unbonding transaction, if in progress */
    unbonding_transaction: UnbondingTransaction | null;
  };
}

export const getStakingStatus = async (
  txid: string
): Promise<StakingStatusResponse> => {
  const spinner = ora("Checking staking status").start();
  try {
    const response = await stakingApi.get<StakingStatusResponse>(
      `/bitcoin/staking-status/${txid}`
    );
    spinner.succeed("Staking status retrieved");
    return response.data;
  } catch (error) {
    spinner.fail("Failed to get staking status");
    throw error;
  }
};
