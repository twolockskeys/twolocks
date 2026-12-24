// LOCAL FORK helpers (anvil). The public Robinhood Chain RPCs keep only recent state, so a fork goes stale after a few
// minutes; refreshFork re-forks at the latest block and deploys the factory again.
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { publicClient, robinhood, factoryAbi, factoryBytecode } from "./chain.mjs";
// anvil's well-known dev key #0 (public, only ever used on the local fork)
export const DEV = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
export const STALE = /historical state .* is not available|missing trie node|header not found/i;

export async function deployFactory(rpc) {
  const pc = publicClient(rpc), wc = createWalletClient({ account: DEV, chain: robinhood(rpc), transport: http(rpc) });
  const hash = await wc.deployContract({ abi: factoryAbi, bytecode: factoryBytecode });
  const r = await pc.waitForTransactionReceipt({ hash });
  return { factory: r.contractAddress, forkBlock: Number(r.blockNumber) - 1 };
}
export async function refreshFork(info) {
  const pc = publicClient(info.rpc);
  // no upstream = a blank local chain (the Windows app uses one when it cannot reach a public RPC)
  await pc.request({ method: "anvil_reset", params: info.upstream ? [{ forking: { jsonRpcUrl: info.upstream } }] : [] });
  return { ...info, ...(await deployFactory(info.rpc)), refreshed: new Date().toISOString() };
}
