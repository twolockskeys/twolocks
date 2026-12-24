// The in-browser practice chain (lib/practice-chain.mjs) against Foundry's anvil: the same deterministic flow on both
// must give the same gas for every transaction, the same refusals (error name and arguments) and the same balances.
// anvil runs as a blank local chain (no fork) with chain id 4663 and Cancun rules; this test starts and stops it by PID.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createPublicClient, createWalletClient, custom, http, parseEther, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createPracticeChain, intrinsicGas } from "../lib/practice-chain.mjs";
import { robinhood, factoryAbi, factoryBytecode, readWallet, ETH_TOKEN } from "../lib/chain.mjs";
import { buildKeySet } from "../lib/keys.mjs";
import { fromHex, keccak, utf8, toHex as bHex } from "../lib/bytes.mjs";
import { createLedger, memoryStorage } from "../lib/ledger.mjs";
import { createWallet, everydaySpend, sendBackup, refusalOf, backupArgs, encodeParams } from "../lib/ops.mjs";

const pk = (s) => bHex(keccak(utf8("practice-chain test " + s)));
const addr = (s) => privateKeyToAccount(pk(s)).address;
const SEED = bHex(keccak(utf8("practice-chain test seed")));
const KS = buildKeySet(fromHex(SEED), 4663, 0);

/** One fixed flow. Returns every gas number, refusal and final balance, in order. */
async function flow(transport) {
  const chain = robinhood("http://127.0.0.1"), pc = createPublicClient({ chain, transport, pollingInterval: 20 });
  const wc = (k) => createWalletClient({ account: privateKeyToAccount(pk(k)), chain, transport, pollingInterval: 20 });
  const fund = (a, e) => pc.request({ method: "anvil_setBalance", params: [a, toHex(parseEther(e))] });
  const out = [];
  for (const k of ["dev", "everyday", "gas"]) await fund(addr(k), "10");
  const dh = await wc("dev").deployContract({ abi: factoryAbi, bytecode: factoryBytecode });
  const fr = await pc.waitForTransactionReceipt({ hash: dh });
  out.push(["deploy factory", Number(fr.gasUsed)]);
  const cw = await createWallet({ pc, wc: wc("gas"), factory: fr.contractAddress, everyday: addr("everyday"), keySet: KS, limits: [{ token: ETH_TOKEN.address, limit: parseEther("0.5") }], salt: pk("salt") });
  const W = cw.wallet;
  out.push(["create wallet", Number((await pc.getTransactionReceipt({ hash: cw.hash })).gasUsed)]);
  await fund(W, "5");
  out.push(["everyday spend 0.2", (await everydaySpend({ pc, wc: wc("everyday"), wallet: W, token: ETH_TOKEN.address, to: addr("shop"), amount: parseEther("0.2") })).gasUsed]);
  let w = await readWallet(pc, W, [ETH_TOKEN]);
  const ev = privateKeyToAccount(pk("everyday")), gas = privateKeyToAccount(pk("gas"));
  out.push(["refusal: over the limit", await refusalOf({ pc, account: ev, address: W, functionName: "spend", args: [ETH_TOKEN.address, addr("shop"), w.tokens[0].leftToday + 1n] })]);
  const ledger = createLedger(memoryStorage()); ledger.register({ chainId: 4663, wallet: W, root: KS.root });
  const sg = (action, p) => { const params = encodeParams(action, p); return { params, s: ledger.signOnce({ seed: fromHex(SEED), chainId: 4663, wallet: W, root: KS.root, levels: KS.levels, chainNext: w.nextIndex, action, params }) }; };
  let { params, s } = sg("Send", { token: ETH_TOKEN.address, to: addr("big"), amount: parseEther("2") });
  out.push(["backup send 2", (await sendBackup({ pc, wc: wc("gas"), wallet: W, action: "Send", params, signed: s })).gasUsed]);
  out.push(["refusal: replayed backup signature", await refusalOf({ pc, account: gas, address: W, functionName: "backup", args: backupArgs("Send", params, s) })]);
  out.push(["refusal: everyday key replaces the backup", await refusalOf({ pc, account: ev, address: W, functionName: "backup", args: [5, encodeParams("ReplaceBackup", { pubSeed: pk("x"), root: pk("y") }), 1n, Array(67).fill(pk("z")), Array(8).fill(pk("z"))] })]);
  w = await readWallet(pc, W, [ETH_TOKEN]);
  ({ params, s } = sg("Drill", {}));
  out.push(["on-chain drill", (await sendBackup({ pc, wc: wc("gas"), wallet: W, action: "Drill", params, signed: s })).gasUsed]);
  w = await readWallet(pc, W, [ETH_TOKEN]);
  ({ params, s } = sg("BreakGlass", { to: addr("rescue"), tokens: [] }));
  out.push(["thief spends what is left today", (await everydaySpend({ pc, wc: wc("everyday"), wallet: W, token: ETH_TOKEN.address, to: addr("thief"), amount: w.tokens[0].leftToday })).gasUsed]);
  out.push(["break glass", (await sendBackup({ pc, wc: wc("gas"), wallet: W, action: "BreakGlass", params, signed: s })).gasUsed]);
  out.push(["refusal: old everyday key after break glass", await refusalOf({ pc, account: ev, address: W, functionName: "spend", args: [ETH_TOKEN.address, addr("thief"), 1n] })]);
  for (const k of ["shop", "big", "thief", "rescue"]) out.push([`balance ${k}`, String(await pc.getBalance({ address: addr(k) }))]);
  return out;
}

test("intrinsic gas: 21000 + 4/16 per calldata byte (+ creation cost)", () => {
  assert.equal(intrinsicGas(new Uint8Array(0), false), 21000n);
  assert.equal(intrinsicGas(Uint8Array.of(0, 1), false), 21020n);
  assert.equal(intrinsicGas(new Uint8Array(33), true), 21000n + 132n + 32000n + 4n);
});

test("practice chain flow: limits, refusals, break glass cap the thief at the daily limit", async () => {
  const ch = await createPracticeChain();
  const r = Object.fromEntries(await flow(custom(ch.provider)));
  assert.equal(r["refusal: over the limit"].name, "OverDailyLimit");
  assert.equal(r["refusal: replayed backup signature"].name, "UsedKey");
  assert.equal(r["refusal: old everyday key after break glass"].name, "NotEveryday");
  assert.equal(r["balance thief"], String(parseEther("0.3")));   // 0.5 limit minus the 0.2 already spent today
  assert.equal(r["balance rescue"], String(parseEther("2.5")));  // 5 - 0.2 - 2 - 0.3 thief
});

const hasAnvil = spawnSync("anvil", ["--version"]).status === 0;
test("practice chain == anvil (Foundry): same gas per transaction, same refusals, same balances", { skip: !hasAnvil && "anvil not installed" }, async () => {
  const port = 8599, rpc = `http://127.0.0.1:${port}`;
  const p = spawn("anvil", ["--port", String(port), "--chain-id", "4663", "--hardfork", "cancun", "--gas-price", "0", "--base-fee", "0", "--silent"], { stdio: "ignore", windowsHide: true });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const ch = await createPracticeChain();
    const [a, b] = [await flow(custom(ch.provider)), await flow(http(rpc))];
    for (let i = 0; i < a.length; i++) assert.deepEqual(a[i], b[i], `step "${a[i][0]}": practice ${JSON.stringify(a[i][1])} vs anvil ${JSON.stringify(b[i][1])}`);
    console.log(a.map(([k, v]) => `${k}: ${typeof v === "object" ? v.name : v}`).join("\n"));
  } finally { p.kill(); spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" }); }
});
