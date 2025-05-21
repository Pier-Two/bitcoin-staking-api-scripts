import { btcstakingtx, incentivetx } from "@babylonlabs-io/babylon-proto-ts";
import { Registry } from "@cosmjs/proto-signing";

// List of messages to register
const msgTypes = [
  ["/babylon.btcstaking.v1.MsgCreateBTCDelegation", btcstakingtx.MsgCreateBTCDelegation],
  ["/babylon.incentive.MsgWithdrawReward", incentivetx.MsgWithdrawReward],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
] as Array<[string, any]>;

// Create Registry
export const createBbnRegistry = () => new Registry(msgTypes);
