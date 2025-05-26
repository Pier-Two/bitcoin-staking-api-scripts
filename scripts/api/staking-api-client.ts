import axios, { AxiosInstance } from "axios";
import { apiBaseUrl } from "../helpers/config";

/**
 * Common response format for all API responses
 */
interface ApiResponse<T> {
  data: T;
}

/**
 * Represents the status of a staking transaction
 */
export type StakingStatus =
  | "staking-transaction-broadcasted"
  | "staking-transaction-confirmed"
  | "registration-transaction-confirmed";

/**
 * Represents the details of a staking transaction
 */
export interface StakingTransaction {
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
 * Represents the details of an unbonding transaction
 */
export interface UnbondingTransaction {
  /** The transaction ID of the unbonding transaction */
  txid: string;
  /** Whether the transaction has been confirmed on the blockchain */
  confirmed: boolean;
  /** Whether the transaction has been broadcasted to the network */
  broadcasted: boolean;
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
    /** Details about the unbonding transaction (if any) */
    unbonding_transaction?: UnbondingTransaction;
  };
}

/**
 * Build staking transaction response
 */
export interface BuildStakingTransactionResponse {
  unsignedStakingTx: string;
  stakingTxId: string;
}

/**
 * Build staking transaction request
 */
export interface BuildStakingTransactionRequest {
  publicKey: string;
  stakingAddress: string;
  amountSatoshi: number;
  timeLock: number;
  autoFund: boolean;
}

/**
 * Delegation payloads response
 */
export interface DelegationPayloadsResponse {
  slashingPsbtHex: string;
  unbondingSlashingPsbtHex: string;
  babylonAddress: string;
}

/**
 * Delegation payloads request
 */
export interface DelegationPayloadsRequest {
  staking_tx_id: string;
  babylon_address: string;
}

/**
 * Build registration transaction response
 */
export interface BuildRegistrationTransactionResponse {
  transaction: string;
  gas_estimate: number;
}

/**
 * Signed payloads request data
 */
export interface SignedPayloads {
  slashing_psbt_hex: string;
  unbonding_slashing_psbt_hex: string;
  babylon_address: string;
}

/**
 * Build registration transaction request
 */
export interface BuildRegistrationTransactionRequest {
  staking_tx_id: string;
  signed_payloads: SignedPayloads;
}

/**
 * Build unbonding transaction response
 */
export interface BuildUnbondingTransactionResponse {
  unbonding_psbt: string;
  instructions: string;
  staking_param_version: string;
}

/**
 * Build unbonding transaction request
 */
export interface BuildUnbondingTransactionRequest {
  staking_tx_id: string;
}

/**
 * Submit unbonding transaction response
 */
export interface SubmitUnbondingTransactionResponse {
  success: boolean;
  txid?: string;
  message?: string;
}

/**
 * Submit unbonding transaction request
 */
export interface SubmitUnbondingTransactionRequest {
  staking_tx_id: string;
  signed_unbonding_tx: string;
}

/**
 * Build withdrawal transaction response
 */
export interface BuildWithdrawalTransactionResponse {
  withdrawal_psbt: string;
  instructions: string;
  staking_param_version: number;
  fee_rate: number;
}

/**
 * Build withdrawal transaction request
 */
export interface BuildWithdrawalTransactionRequest {
  staking_tx_id: string;
  withdrawal_type: "early_unbonded" | "timelock_expired" | "slashing";
}

/**
 * Submit withdrawal transaction response
 */
export interface SubmitWithdrawalTransactionResponse {
  withdrawalTxId: string;
  message: string;
}

/**
 * Submit withdrawal transaction request
 */
export interface SubmitWithdrawalTransactionRequest {
  staking_tx_id: string;
  signed_withdrawal_tx: string;
  withdrawal_type: "early_unbonded" | "timelock_expired" | "slashing";
}

/**
 * Staking parameters response
 */
export interface StakingParamsResponse {
  params: {
    minStakingValueSat: number;
    maxStakingValueSat: number;
    minStakingTimeBlocks: number;
    maxStakingTimeBlocks: number;
    unbondingTime: number;
    confirmationDepth: number;
    version: number;
    isStakingOpen: boolean;
  };
}

/**
 * StakingApi client with typed methods for all Bitcoin staking operations
 */
class StakingApiClient {
  private client: AxiosInstance;

  constructor(baseURL: string = apiBaseUrl) {
    this.client = axios.create({
      baseURL,
      timeout: 30000, // 30 second timeout
    });
  }

  /**
   * Build a staking transaction
   * @param params The parameters for building the staking transaction
   * @returns A promise resolving to the unsigned staking transaction
   */
  async buildStakingTransaction(
    params: BuildStakingTransactionRequest,
  ): Promise<ApiResponse<BuildStakingTransactionResponse>> {
    const response = await this.client.post<ApiResponse<BuildStakingTransactionResponse>>(
      "/bitcoin/build-staking-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Get delegation payloads for a staking transaction
   * @param params The parameters for getting delegation payloads
   * @returns A promise resolving to the delegation payloads
   */
  async getDelegationPayloads(
    params: DelegationPayloadsRequest,
  ): Promise<ApiResponse<DelegationPayloadsResponse>> {
    const response = await this.client.post<ApiResponse<DelegationPayloadsResponse>>(
      "/bitcoin/delegation-payloads",
      params,
    );
    return response.data;
  }

  /**
   * Build a registration transaction
   * @param params The parameters for building the registration transaction
   * @returns A promise resolving to the registration transaction
   */
  async buildRegistrationTransaction(
    params: BuildRegistrationTransactionRequest,
  ): Promise<ApiResponse<BuildRegistrationTransactionResponse>> {
    const response = await this.client.post<ApiResponse<BuildRegistrationTransactionResponse>>(
      "/bitcoin/build-registration-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Build an unbonding transaction
   * @param params The parameters for building the unbonding transaction
   * @returns A promise resolving to the unbonding transaction
   */
  async buildUnbondingTransaction(
    params: BuildUnbondingTransactionRequest,
  ): Promise<ApiResponse<BuildUnbondingTransactionResponse>> {
    const response = await this.client.post<ApiResponse<BuildUnbondingTransactionResponse>>(
      "/bitcoin/build-unbonding-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Submit an unbonding transaction
   * @param params The parameters for submitting the unbonding transaction
   * @returns A promise resolving to the submission response
   */
  async submitUnbondingTransaction(
    params: SubmitUnbondingTransactionRequest,
  ): Promise<ApiResponse<SubmitUnbondingTransactionResponse>> {
    const response = await this.client.post<ApiResponse<SubmitUnbondingTransactionResponse>>(
      "/bitcoin/submit-unbonding-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Get the staking status for a transaction
   * @param txid The transaction ID to check
   * @returns A promise resolving to the staking status
   */
  async getStakingStatus(txid: string): Promise<StakingStatusResponse> {
    const response = await this.client.get<StakingStatusResponse>(
      `/bitcoin/staking-status/${txid}`,
    );
    return response.data;
  }

  /**
   * Build a withdrawal transaction
   * @param params The parameters for building the withdrawal transaction
   * @returns A promise resolving to the withdrawal transaction
   */
  async buildWithdrawalTransaction(
    params: BuildWithdrawalTransactionRequest,
  ): Promise<ApiResponse<BuildWithdrawalTransactionResponse>> {
    const response = await this.client.post<ApiResponse<BuildWithdrawalTransactionResponse>>(
      "/bitcoin/build-withdrawal-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Submit a withdrawal transaction
   * @param params The parameters for submitting the withdrawal transaction
   * @returns A promise resolving to the submission response
   */
  async submitWithdrawalTransaction(
    params: SubmitWithdrawalTransactionRequest,
  ): Promise<ApiResponse<SubmitWithdrawalTransactionResponse>> {
    const response = await this.client.post<ApiResponse<SubmitWithdrawalTransactionResponse>>(
      "/bitcoin/submit-withdrawal-transaction",
      params,
    );
    return response.data;
  }

  /**
   * Get current staking parameters
   * @returns A promise resolving to the staking parameters
   */
  async getStakingParams(): Promise<ApiResponse<StakingParamsResponse>> {
    const response =
      await this.client.get<ApiResponse<StakingParamsResponse>>("/bitcoin/staking-params");
    return response.data;
  }

  /**
   * Check if the API server is running
   * @returns A promise that resolves if the server is healthy, or rejects if it's not
   */
  async checkHealth(): Promise<boolean> {
    const response = await this.client.get<string>("/health");
    if (response.data !== "HEALTHY") {
      throw new Error(`API server is not healthy. Response: ${response.data}`);
    }
    return true;
  }
}

// Export a singleton instance
export const stakingApiClient = new StakingApiClient();
