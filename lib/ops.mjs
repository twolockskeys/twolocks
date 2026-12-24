// Wallet operations shared by the CLI, the fork scripts and the /app practice page.
// `wc` is a viem wallet client (the account pays gas), `pc` a public client.
import { getAddress, decodeErrorResult, encodeFunctionData, BaseError, ContractFunctionRevertedError } from "viem";
import { walletAbi, factoryAbi } from "./chain.mjs";
import { encodeParams, ACTION } from "./digest.mjs";

export async function createWallet({ pc, wc, factory, everyday, keySet, limits = [], salt = "0x" + "00".repeat(32) }) {
  const tokens = limits.map((l) => getAddress(l.token)), amounts = limits.map((l) => BigInt(l.limit));
  const args = [getAddress(everyday), keySet.pubSeed, keySet.root, tokens, amounts, salt];
  const wallet = await pc.readContract({ address: factory, abi: factoryAbi, functionName: "predict", args: [wc.account.address, ...args] });
  const hash = await wc.writeContract({ address: factory, abi: factoryAbi, functionName: "create", args, chain: wc.chain });
  const receipt = await pc.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("wallet creation failed");
  return { wallet, hash, block: Number(receipt.blockNumber) };
}

/** Name of a TwoLocks custom error from a viem error, or the short message. */
export function errorName(e) {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r?.data?.errorName) return { name: r.data.errorName, args: (r.data.args ?? []).map(String) };
    const raw = e.walk((x) => typeof x?.data === "string" && x.data.startsWith("0x"))?.data;
    if (raw) try { const d = decodeErrorResult({ abi: walletAbi, data: raw }); return { name: d.errorName, args: (d.args ?? []).map(String) }; } catch {}
  }
  return { name: "Error", args: [String(e.shortMessage || e.message).split("\n")[0]] };
}

export async function everydaySpend({ pc, wc, wallet, token, to, amount }) {
  const hash = await wc.writeContract({ address: wallet, abi: walletAbi, functionName: "spend", args: [getAddress(token), getAddress(to), BigInt(amount)], chain: wc.chain });
  const r = await pc.waitForTransactionReceipt({ hash });
  return { hash, block: Number(r.blockNumber), status: r.status, gasUsed: Number(r.gasUsed) };
}

/** Build the call for a signed backup action. `signed` = { index, sig, path } from ledger.signOnce. */
export function backupArgs(action, params, signed) {
  return [ACTION[action], params, BigInt(signed.index), signed.sig, signed.path];
}
export async function sendBackup({ pc, wc, wallet, action, params, signed }) {
  const hash = await wc.writeContract({ address: wallet, abi: walletAbi, functionName: "backup", args: backupArgs(action, params, signed), chain: wc.chain, gas: 1_500_000n });
  const r = await pc.waitForTransactionReceipt({ hash });
  return { hash, block: Number(r.blockNumber), status: r.status, gasUsed: Number(r.gasUsed) };
}
/** Simulate a call and return the refusal (error name) or null if it would pass. */
export async function refusalOf({ pc, account, address, functionName, args }) {
  try { await pc.simulateContract({ account, address, abi: walletAbi, functionName, args }); return null; }
  catch (e) { return errorName(e); }
}
export const calldata = (functionName, args) => encodeFunctionData({ abi: walletAbi, functionName, args });
export { encodeParams };
