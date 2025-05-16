import mempoolJS from "@mempool/mempool.js";

export const broadcastTx = async (txHex: string) => {
  const {
    bitcoin: { transactions },
  } = mempoolJS({
    hostname: "mempool.space",
    network: "signet",
  });

  try {
    const txid = (await transactions.postTx({ txhex: txHex })) as string;
    return txid;
  } catch (error) {
    throw new Error(error?.response?.data ?? "Failed to broadcast transaction");
  }
};
