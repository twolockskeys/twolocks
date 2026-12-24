// PRACTICE CHAIN: a small Ethereum node that runs inside one browser tab (or Node), for /app practice mode.
// It runs the real compiled contract bytecode (lib/artifacts.json, from contracts/out) in @ethereumjs/evm
// (MPL-2.0, unmodified), Cancun rules like contracts/foundry.toml, chain id 4663 so signed messages bind the same id.
// One transaction per block, gas price 0 (practice gas is free), real gas use and real reverts. Nothing leaves the tab.
// It speaks the JSON-RPC subset that viem needs, exposed as an EIP-1193 provider: use it with viem's custom() transport.
import { createEVM } from "@ethereumjs/evm";
import { createCustomCommon, Mainnet, Hardfork } from "@ethereumjs/common";
import { SimpleStateManager } from "@ethereumjs/statemanager";
import { createAddressFromString, createZeroAddress, Account } from "@ethereumjs/util";
import { parseTransaction, recoverTransactionAddress, keccak256, toHex, hexToBytes, bytesToHex, getAddress } from "viem";

export const PRACTICE_LABEL = "Practice chain in this browser tab. Nothing is sent.";
const GAS_CAP = 30_000_000n;
const hx = (n) => "0x" + BigInt(n).toString(16);
const rpcError = (code, message, data) => Object.assign(new Error(message), { code, data });

/** Intrinsic gas under Cancun: 21000, calldata 4/16 per byte, contract creation 32000 + 2 per initcode word. */
export function intrinsicGas(data, isCreate) {
  let g = 21000n;
  for (const b of data) g += b === 0 ? 4n : 16n;
  if (isCreate) g += 32000n + 2n * BigInt(Math.ceil(data.length / 32));
  return g;
}

export async function createPracticeChain({ chainId = 4663, startTime = Math.floor(Date.now() / 1000) } = {}) {
  const common = createCustomCommon({ chainId, name: "practice" }, Mainnet, { hardfork: Hardfork.Cancun });
  const sm = new SimpleStateManager({ common });
  const evm = await createEVM({ common, stateManager: sm });
  const blocks = [{ number: 0n, timestamp: BigInt(startTime), hash: keccak256(toHex("twolocks practice genesis " + startTime)), txs: [] }];
  const txs = new Map(), receipts = new Map(), logs = [];
  let offset = 0n; // evm_increaseTime

  const head = () => blocks.at(-1);
  const nextHeader = () => {
    const now = BigInt(Math.floor(Date.now() / 1000)) + offset;
    const ts = now > head().timestamp ? now : head().timestamp + 1n;
    return { number: head().number + 1n, coinbase: createZeroAddress(), timestamp: ts, difficulty: 0n, prevRandao: new Uint8Array(32), gasLimit: GAS_CAP, baseFeePerGas: 0n, getBlobGasPrice: () => 1n };
  };
  const acct = async (a) => (await sm.getAccount(createAddressFromString(a))) ?? new Account();

  /** Run one message. commit=false runs it on a checkpoint and throws the state away. */
  async function run({ from, to, data = "0x", value = 0n, gas }, header, commit) {
    const caller = createAddressFromString(getAddress(from ?? "0x0000000000000000000000000000000000000000"));
    const bytes = hexToBytes(data || "0x"), isCreate = !to;
    const intrinsic = intrinsicGas(bytes, isCreate), limit = gas ?? GAS_CAP;
    if (limit < intrinsic) return { ok: false, gasUsed: limit, error: "intrinsic gas too low", returnData: "0x", logs: [] };
    sm.originalStorageCache.clear(); // EIP-2200/3529 gas uses the value each slot had at the start of THIS transaction
    await sm.checkpoint();
    // runCall itself raises the caller's nonce at depth 0 (sendRaw re-applies it if the transaction reverts)
    // the same warm set a real transaction starts with (EIP-2929 / EIP-3651)
    evm.journal.addAlwaysWarmAddress(caller.toString());
    if (to) evm.journal.addAlwaysWarmAddress(getAddress(to));
    evm.journal.addAlwaysWarmAddress(header.coinbase.toString());
    let r;
    try {
      r = await evm.runCall({ caller, origin: caller, to: to ? createAddressFromString(getAddress(to)) : undefined, value: BigInt(value), data: bytes, gasLimit: limit - intrinsic, gasPrice: 0n, block: { header } });
    } finally { await evm.journal.cleanup(); }
    const ex = r.execResult, failed = !!ex.exceptionError;
    let used = intrinsic + ex.executionGasUsed;
    if (!failed) used -= [ex.gasRefund ?? 0n, used / 5n].reduce((a, b) => (a < b ? a : b));
    const out = { ok: !failed, gasUsed: used, error: ex.exceptionError?.error, returnData: bytesToHex(ex.returnValue ?? new Uint8Array()), created: !failed && r.createdAddress ? getAddress(r.createdAddress.toString()) : null,
      logs: failed ? [] : (ex.logs ?? []).map(([addr, topics, d]) => ({ address: getAddress(bytesToHex(addr)), topics: topics.map(bytesToHex), data: bytesToHex(d) })) };
    if (commit) await sm.commit(); else await sm.revert();
    return out;
  }
  const callRes = (r) => { if (!r.ok) throw rpcError(3, r.error === "revert" ? "execution reverted" : `execution failed: ${r.error}`, r.returnData); return r; };

  async function estimate(tx) {
    const header = nextHeader(), first = await run({ ...tx, gas: GAS_CAP }, header, false);
    callRes(first);
    let lo = first.gasUsed - 1n, hi = GAS_CAP; // binary search like anvil: the smallest limit that still succeeds
    if ((await run({ ...tx, gas: first.gasUsed * 2n }, header, false)).ok) hi = first.gasUsed * 2n;
    while (hi - lo > 1000n) { const mid = (lo + hi) / 2n; if ((await run({ ...tx, gas: mid }, header, false)).ok) hi = mid; else lo = mid; }
    return hi;
  }
  function mine(header, entry) {
    const hash = keccak256(toHex(`block ${header.number} ${entry?.hash ?? ""} ${header.timestamp}`));
    const b = { number: header.number, timestamp: header.timestamp, hash, txs: entry ? [entry.hash] : [] };
    blocks.push(b);
    return b;
  }
  async function sendRaw(raw) {
    const tx = parseTransaction(raw), from = await recoverTransactionAddress({ serializedTransaction: raw });
    const hash = keccak256(raw), a = await acct(from);
    if (BigInt(tx.nonce ?? 0) !== a.nonce) throw rpcError(-32003, `nonce too ${BigInt(tx.nonce ?? 0) < a.nonce ? "low" : "high"}: expected ${a.nonce}`);
    if (tx.chainId !== undefined && tx.chainId !== chainId) throw rpcError(-32003, "wrong chain id");
    if (a.balance < BigInt(tx.value ?? 0)) throw rpcError(-32003, "insufficient funds for transfer");
    const header = nextHeader();
    const r = await run({ from, to: tx.to, data: tx.data, value: tx.value ?? 0n, gas: tx.gas ?? GAS_CAP }, header, true);
    if (!r.ok) { const acc = await acct(from); acc.nonce = a.nonce + 1n; await sm.putAccount(createAddressFromString(from), acc); } // a reverted tx still uses its nonce
    const b = mine(header, { hash });
    const rlogs = r.logs.map((l, i) => ({ ...l, blockNumber: hx(b.number), blockHash: b.hash, transactionHash: hash, transactionIndex: "0x0", logIndex: hx(i), removed: false }));
    logs.push(...rlogs);
    txs.set(hash, { hash, from: getAddress(from), to: tx.to ? getAddress(tx.to) : null, input: tx.data ?? "0x", value: hx(tx.value ?? 0n), nonce: hx(tx.nonce ?? 0), gas: hx(tx.gas ?? GAS_CAP), gasPrice: "0x0", blockNumber: hx(b.number), blockHash: b.hash, transactionIndex: "0x0", type: "0x2", chainId: hx(chainId) });
    receipts.set(hash, { transactionHash: hash, transactionIndex: "0x0", blockHash: b.hash, blockNumber: hx(b.number), from: getAddress(from), to: tx.to ? getAddress(tx.to) : null, cumulativeGasUsed: hx(r.gasUsed), gasUsed: hx(r.gasUsed), effectiveGasPrice: "0x0", contractAddress: r.created, logs: rlogs, logsBloom: "0x" + "00".repeat(256), status: r.ok ? "0x1" : "0x0", type: "0x2" });
    return hash;
  }
  const blockJson = (b, full) => ({ number: hx(b.number), hash: b.hash, parentHash: b.number ? blocks[Number(b.number) - 1].hash : "0x" + "00".repeat(32), timestamp: hx(b.timestamp), gasLimit: hx(GAS_CAP), gasUsed: "0x0", baseFeePerGas: "0x0", miner: "0x" + "00".repeat(20), difficulty: "0x0", nonce: "0x0000000000000000", extraData: "0x", logsBloom: "0x" + "00".repeat(256), sha3Uncles: "0x" + "00".repeat(32), stateRoot: "0x" + "00".repeat(32), transactionsRoot: "0x" + "00".repeat(32), receiptsRoot: "0x" + "00".repeat(32), size: "0x0", totalDifficulty: "0x0", uncles: [], mixHash: "0x" + "00".repeat(32), transactions: full ? b.txs.map((h) => txs.get(h)) : b.txs });
  const blockOf = (tag) => (tag === undefined || tag === "latest" || tag === "pending" || tag === "safe" || tag === "finalized" ? head() : tag === "earliest" ? blocks[0] : blocks[Number(BigInt(tag))]);
  const txArg = (t) => ({ from: t.from, to: t.to, data: t.data ?? t.input, value: t.value ? BigInt(t.value) : 0n, gas: t.gas ? BigInt(t.gas) : undefined });

  const methods = {
    eth_chainId: () => hx(chainId),
    net_version: () => String(chainId),
    eth_blockNumber: () => hx(head().number),
    eth_gasPrice: () => "0x0",
    eth_maxPriorityFeePerGas: () => "0x0",
    eth_feeHistory: () => ({ oldestBlock: hx(head().number), baseFeePerGas: ["0x0", "0x0"], gasUsedRatio: [0], reward: [["0x0"]] }),
    eth_getBlockByNumber: ([tag, full]) => { const b = blockOf(tag); return b ? blockJson(b, full) : null; },
    eth_getBlockByHash: ([h, full]) => { const b = blocks.find((x) => x.hash === h); return b ? blockJson(b, full) : null; },
    eth_getBalance: async ([a]) => hx((await acct(a)).balance),
    eth_getTransactionCount: async ([a]) => hx((await acct(a)).nonce),
    eth_getCode: async ([a]) => bytesToHex(await sm.getCode(createAddressFromString(getAddress(a)))),
    eth_call: async ([t]) => callRes(await run(txArg(t), nextHeader(), false)).returnData,
    eth_estimateGas: async ([t]) => hx(await estimate(txArg(t))),
    eth_sendRawTransaction: ([raw]) => sendRaw(raw),
    eth_getTransactionReceipt: ([h]) => receipts.get(h) ?? null,
    eth_getTransactionByHash: ([h]) => txs.get(h) ?? null,
    eth_getLogs: ([f]) => {
      const from = f.fromBlock && f.fromBlock !== "latest" ? BigInt(f.fromBlock) : head().number, to = f.toBlock && f.toBlock !== "latest" ? BigInt(f.toBlock) : head().number;
      const addrs = f.address ? [f.address].flat().map((x) => x.toLowerCase()) : null;
      return logs.filter((l) => BigInt(l.blockNumber) >= from && BigInt(l.blockNumber) <= to && (!addrs || addrs.includes(l.address.toLowerCase())) &&
        (f.topics ?? []).every((t, i) => t == null || [t].flat().includes(l.topics[i])));
    },
    // practice-only helpers, same names as anvil
    anvil_setBalance: async ([a, v]) => { const ad = createAddressFromString(getAddress(a)), acc = (await sm.getAccount(ad)) ?? new Account(); acc.balance = BigInt(v); await sm.putAccount(ad, acc); return null; },
    evm_increaseTime: ([s]) => { offset += BigInt(s); return hx(offset); },
    evm_mine: () => { mine(nextHeader()); return "0x0"; },
  };
  const provider = {
    async request({ method, params = [] }) {
      const f = methods[method];
      if (!f) throw rpcError(-32601, `method not available on the practice chain: ${method}`);
      return f(params);
    },
  };
  return { provider, label: PRACTICE_LABEL, chainId, head: () => Number(head().number), evm };
}
