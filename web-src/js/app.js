// Practice mode. By default the wallet contract runs on a practice chain inside this tab (lib/practice-chain.mjs:
// the real EVM, the same bytecode as contracts/out); if this server has a local fork running, the details block offers
// it as a second option. Keys are made fresh in the browser. The main view speaks plain words; chain terms (fork,
// RPC, revert, gas, tx) stay in the details block.
import { createPublicClient, createWalletClient, custom, http, parseEther, formatEther, toHex as vHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { $, api, esc, table } from "./common.js";
import { robinhood, walletAbi, readWallet, ETH_TOKEN, factoryAbi, factoryBytecode } from "../../lib/chain.mjs";
import { fromHex } from "../../lib/bytes.mjs";
import { buildKeySetAsync, rawSign } from "../../lib/keys.mjs";
import { newSeed, checkOf, KIND } from "../../lib/backup.mjs";
import { createLedger, Refusal } from "../../lib/ledger.mjs";
import { localDrill } from "../../lib/drill.mjs";
import { digestOf } from "../../lib/digest.mjs";
import { createWallet, everydaySpend, sendBackup, refusalOf, backupArgs, encodeParams } from "../../lib/ops.mjs";

const TAB = "Practice chain in this browser tab. Nothing is sent.";
const PLAIN = {
  OverDailyLimit: "The everyday key can only send what is left of today's limit.",
  BadSignature: "That is not a valid backup signature for this wallet.",
  UsedKey: "That one-time backup key was already used.",
  NotEveryday: "That key is no longer the everyday key of this wallet.",
  NotLower: "The everyday key may only lower a limit.",
  KeysExhausted: "All 256 backup keys are used.",
};
const S = { cfg: null, net: null, keys: null, ks: null, wallet: null, last: null, vectors: null, busy: false, booting: true, mode: "tab" };
const ledger = createLedger({ read: () => JSON.parse(localStorage.getItem("twolocks-practice-ledger") || "null"), write: (o) => localStorage.setItem("twolocks-practice-ledger", JSON.stringify(o)) });

/** A network to practise on: the chain in this tab (default) or the server's local fork. */
async function connect(mode) {
  if (mode === "fork") {
    const fresh = await api("/api/fork/fresh", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const transport = http(location.origin + "/rpc/fork");
    tlog(`local fork re-forked at block ${fresh.forkBlock}; factory ${fresh.factory}`);
    return mk(transport, fresh.factory, "Local fork on this computer. Nothing is sent to the live chain.", "fork");
  }
  const { createPracticeChain } = await import("../../lib/practice-chain.mjs");
  const ch = await createPracticeChain(), transport = custom(ch.provider), chain = robinhood("http://127.0.0.1");
  const dev = privateKeyToAccount(generatePrivateKey()), pc = createPublicClient({ chain, transport, pollingInterval: 30 });
  await pc.request({ method: "anvil_setBalance", params: [dev.address, vHex(parseEther("10"))] });
  const hash = await createWalletClient({ account: dev, chain, transport }).deployContract({ abi: factoryAbi, bytecode: factoryBytecode });
  const r = await pc.waitForTransactionReceipt({ hash });
  tlog(`practice chain started in this tab (chain id 4663); wallet factory deployed at ${r.contractAddress}, gas ${Number(r.gasUsed).toLocaleString("en-US")}`);
  return mk(transport, r.contractAddress, TAB, "tab");
}
function mk(transport, factory, label, kind) {
  const chain = robinhood("http://127.0.0.1"), pollingInterval = kind === "tab" ? 30 : 300;
  const pc = createPublicClient({ chain, transport, pollingInterval });
  const wc = (pk) => createWalletClient({ account: privateKeyToAccount(pk), chain, transport, pollingInterval });
  const fund = (a, eth) => pc.request({ method: "anvil_setBalance", params: [a, vHex(parseEther(eth))] });
  return { pc, wc, fund, factory, label, kind };
}

// ---- the two records: plain words for everyone, the technical log in the details block ----
function log(kind, text) {
  const list = $("#log"); list.querySelector(".empty")?.remove();
  const li = document.createElement("li");
  li.className = "e-" + kind;
  li.innerHTML = `<b>${{ ok: "Done", no: "Refused", err: "Problem" }[kind]}</b> ${esc(text)}`;
  list.prepend(li);
}
function tlog(text) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toISOString().slice(11, 19)} ${text}`;
  $("#tlog").prepend(li);
}
const refused = (what, r) => {
  if (!r) { log("err", `${what}: the wallet did NOT refuse. This should not happen.`); tlog(`${what}: not reverted`); return; }
  log("no", `${what}. ${PLAIN[r.name] ?? "The wallet said no."}`);
  tlog(`${what}: reverted with ${r.name}(${(r.args ?? []).join(", ")})`);
};

const say = (t) => ($("#sentence").textContent = t);
const next = (t) => ($("#next-t").textContent = t);
function enable() {
  $("#make").disabled = S.booting || S.busy;
  $("#create").disabled = !S.ks || !!S.wallet || S.busy;
  document.querySelectorAll("[data-need=wallet]").forEach((b) => (b.disabled = !S.wallet || S.busy));
  document.querySelectorAll("[data-go]:not([data-need])").forEach((b) => (b.disabled = S.busy));
  $("#use-fork") && ($("#use-fork").disabled = S.busy);
  if (S.booting) return;
  if (!S.ks) { say("You do not have a practice wallet yet."); next("Step 1: make two fresh keys."); }
  else if (!S.wallet) { say("Your two keys are ready. They are not on a wallet yet."); next("Step 2: create the wallet."); }
}
const screens = [...document.querySelectorAll("[data-screen]")];
let cur = 0;
function show(n, focus = true) {
  cur = Math.max(0, Math.min(screens.length - 1, n));
  screens.forEach((el, i) => (el.hidden = i !== cur));
  document.querySelectorAll("[data-go]").forEach((b) => (+b.dataset.go === cur ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current")));
  if (focus) screens[cur].querySelector("h2").focus({ preventScroll: true });
}
screens.forEach((el) => el.querySelector("h2").setAttribute("tabindex", "-1"));
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-go]"), nx = e.target.closest("[data-next]"), bk = e.target.closest("[data-back]");
  if (g) show(+g.dataset.go); else if (nx) show(cur + 1); else if (bk) show(cur - 1);
});
async function busy(fn) {
  if (S.busy) return;
  S.busy = true; document.body.dataset.busy = "1"; enable();
  try { await fn(); } catch (e) {
    if (e instanceof Refusal) { log("no", `This browser refused to sign: ${e.message}`); tlog(`client refusal ${e.code}`); }
    else { log("err", "Something went wrong. Nothing real was sent. Try the step again, or start over at step 1."); tlog(`error: ${e.shortMessage || e.message}`); }
  } finally { S.busy = false; enable(); if (S.wallet) await showStatus().catch(() => {}); document.body.dataset.busy = "0"; }
}
const ago = (d) => (d === null ? "never" : d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`);
async function showStatus() {
  const w = await readWallet(S.net.pc, S.wallet, [ETH_TOKEN]), t = w.tokens[0];
  const d = w.lastDrill ? Math.floor((w.time - w.lastDrill) / 86400) : null, retired = w.everyday === ETH_TOKEN.address;
  $("#status").innerHTML = `<dl class="wallet-dl"><dt>Balance</dt><dd>${esc(t.fmt.balance)} practice ETH</dd><dt>Daily limit</dt><dd>${esc(t.fmt.limit)}</dd><dt>Left today</dt><dd>${esc(t.fmt.leftToday)}</dd>
    <dt>Everyday key</dt><dd>${retired ? "retired" : "active"}</dd><dt>Backup keys left</dt><dd>${w.keysLeft} of 256</dd><dt>Last drill</dt><dd><b>${ago(d)}</b></dd><dt>Address</dt><dd class="mono-s">${esc(w.wallet.slice(0, 8))}…${esc(w.wallet.slice(-6))}</dd></dl>`;
  $("#last-drill")?.remove();
  const ld = document.createElement("p"); ld.id = "last-drill"; ld.className = "last-drill"; ld.textContent = `Last drill: ${ago(d)}`;
  $("#status").append(ld);
  if (retired) { say(`Break glass is done. The old everyday key is retired; ${t.fmt.balance} practice ETH is left in this wallet and the rest is at the rescue address.`); next("Read the scripted run on the Proof page, or start over at step 1."); }
  else { say(`Your practice wallet holds ${t.fmt.balance} ETH. The everyday key can still send ${t.fmt.leftToday} ETH today. Last drill: ${ago(d)}.`); next(["", "", "Step 3: pay something small.", "Step 4: pay something big with the backup.", "Step 5: run a drill.", "Step 6: swap in a new everyday key.", "Step 7: break glass."][Math.max(2, cur)] || "Step 3: pay something small."); }
  return w;
}
async function signed(action, p) {
  const params = encodeParams(action, p), chainNext = Number(await S.net.pc.readContract({ address: S.wallet, abi: walletAbi, functionName: "nextIndex" }));
  return { params, s: ledger.signOnce({ seed: fromHex(S.keys.seed), chainId: 4663, wallet: S.wallet, root: S.ks.root, levels: S.ks.levels, chainNext, action, params }) };
}
async function backup(action, p, text) {
  const { params, s } = await signed(action, p);
  const tx = await sendBackup({ pc: S.net.pc, wc: S.net.wc(S.keys.gas), wallet: S.wallet, action, params, signed: s });
  S.last = { action, params, s };
  const failed = (await S.net.pc.getContractEvents({ address: S.wallet, abi: walletAbi, eventName: "ActionFailed", fromBlock: BigInt(tx.block), toBlock: BigInt(tx.block) })).length > 0;
  log(failed ? "err" : "ok", `${text}. Backup key ${s.index} is now used up${failed ? ", but the action itself did not go through" : ""}.`);
  tlog(`${action}: backup key ${s.index}, tx ${tx.hash.slice(0, 14)}…, gas ${tx.gasUsed.toLocaleString("en-US")}${failed ? ", ActionFailed event" : ""}`);
  return tx;
}
function backupFile() {
  return { kind: KIND, v: 1, practice: true, chainId: 4663, account: 0, seed: S.keys.seed, check: checkOf(S.keys.seed), pubSeed: S.ks.pubSeed, root: S.ks.root, wallet: S.wallet, made: new Date().toISOString() };
}
async function drill(fileText) {
  const w = await readWallet(S.net.pc, S.wallet, []);
  const r = localDrill({ backup: fileText ?? backupFile(), onchain: w, ledger: ledger.status({ chainId: 4663, wallet: S.wallet, root: w.root, chainNext: w.nextIndex }), vectors: S.vectors, onProgress: (n, t) => ($("#drill-out").textContent = `Rebuilding keys ${n}/${t}…`) });
  $("#drill-out").innerHTML = `<p class="${r.ok ? "ok" : "bad"}">${r.ok ? "The backup works." : "The backup did NOT pass. Do not rely on it."} No key was used and nothing moved.</p>${table(["Check", "Result", "Detail"], r.checks.map((c) => [esc(c.name), `<span class="${c.result}">${c.result === "PASS" ? "passed" : esc(c.result.toLowerCase())}</span>`, esc(c.detail)]))}<p class="note">What no drill can show: ${esc(r.cannot[0])}</p>`;
  log(r.ok ? "ok" : "err", `Local drill ${r.ok ? "passed" : "failed"}. Keys used: none. Moved: nothing.`);
}
const addr = () => privateKeyToAccount(generatePrivateKey()).address;
const amountOf = (sel) => { const v = $(sel).value.trim(); if (!/^\d+(\.\d{1,18})?$/.test(v)) throw new Error("Enter an amount like 0.2"); return parseEther(v); };

$("#make").addEventListener("click", () => busy(async () => {
  $("#make-state").textContent = "Starting a fresh practice chain…";
  S.net = await connect(S.mode);
  S.wallet = null; S.last = null; $("#status").innerHTML = `<p class="note">Appears after step 2.</p>`; $("#drill-out").textContent = "";
  S.keys = { everyday: generatePrivateKey(), gas: generatePrivateKey(), seed: newSeed() };
  const t0 = performance.now();
  S.ks = await buildKeySetAsync(fromHex(S.keys.seed), 4663, 0, (n, t) => ($("#make-state").textContent = `Building the backup keys: ${n} of ${t}`));
  $("#make-state").textContent = `Done in ${((performance.now() - t0) / 1000).toFixed(1)} seconds. Two keys, 256 one-time backup keys.`;
  tlog(`everyday key ${privateKeyToAccount(S.keys.everyday).address}; backup root ${S.ks.root}`);
  const a = $("#download"); $("#dl-row").hidden = false;
  a.href = URL.createObjectURL(new Blob([JSON.stringify(backupFile(), null, 1)], { type: "application/json" }));
  log("ok", "Fresh practice keys made in this browser.");
}));
$("#create").addEventListener("click", () => busy(async () => {
  const N = S.net, ev = privateKeyToAccount(S.keys.everyday).address, gas = privateKeyToAccount(S.keys.gas).address;
  await N.fund(ev, "1"); await N.fund(gas, "1");
  const salt = vHex(crypto.getRandomValues(new Uint8Array(32)));
  const r = await createWallet({ pc: N.pc, wc: N.wc(S.keys.gas), factory: N.factory, everyday: ev, keySet: S.ks, limits: [{ token: ETH_TOKEN.address, limit: parseEther("0.5") }], salt });
  S.wallet = r.wallet;
  await N.fund(S.wallet, "5");
  ledger.register({ chainId: 4663, wallet: S.wallet, root: S.ks.root });
  $("#download").href = URL.createObjectURL(new Blob([JSON.stringify(backupFile(), null, 1)], { type: "application/json" }));
  log("ok", "Wallet created with 5 practice ETH. Limit: 0.5 ETH a day.");
  tlog(`wallet ${S.wallet}, tx ${r.hash.slice(0, 14)}…`);
}));
$("#spend").addEventListener("click", () => busy(async () => {
  const amount = amountOf("#spend-amt");
  const w = await readWallet(S.net.pc, S.wallet, [ETH_TOKEN]);
  if (amount > w.tokens[0].leftToday) { const r = await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.everyday), address: S.wallet, functionName: "spend", args: [ETH_TOKEN.address, addr(), amount] }); return refused(`Everyday key tried to send ${formatEther(amount)} ETH`, r); }
  const tx = await everydaySpend({ pc: S.net.pc, wc: S.net.wc(S.keys.everyday), wallet: S.wallet, token: ETH_TOKEN.address, to: addr(), amount });
  log("ok", `The everyday key sent ${formatEther(amount)} practice ETH.`);
  tlog(`spend: tx ${tx.hash.slice(0, 14)}…, gas ${tx.gasUsed.toLocaleString("en-US")}`);
}));
$("#big").addEventListener("click", () => busy(() => backup("Send", { token: ETH_TOKEN.address, to: addr(), amount: amountOf("#big-amt") }, `The backup sent ${$("#big-amt").value} practice ETH`)));
$("#limit").addEventListener("click", () => busy(() => backup("SetLimit", { token: ETH_TOKEN.address, limit: amountOf("#lim-amt") }, `The backup set the daily limit to ${$("#lim-amt").value} ETH`)));
$("#drill").addEventListener("click", () => busy(() => drill()));
$("#drill-file").addEventListener("change", (e) => busy(async () => { const f = e.target.files[0]; if (f) await drill(await f.text()); }));
$("#drill-chain").addEventListener("click", () => busy(() => backup("Drill", {}, "A drill was recorded on the wallet. Nothing moved")));
$("#wait").addEventListener("click", () => busy(async () => {
  await S.net.pc.request({ method: "evm_increaseTime", params: [vHex(3 * 86400)] }); await S.net.pc.request({ method: "evm_mine", params: [] });
  log("ok", "The practice clock moved 3 days ahead. The daily limit starts fresh.");
}));
$("#r-limit").addEventListener("click", () => busy(async () => {
  const w = await readWallet(S.net.pc, S.wallet, [ETH_TOKEN]), over = w.tokens[0].leftToday + parseEther("0.1");
  refused(`Everyday key tried to send ${formatEther(over)} ETH`, await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.everyday), address: S.wallet, functionName: "spend", args: [ETH_TOKEN.address, S.wallet, over] }));
}));
$("#r-backup").addEventListener("click", () => busy(async () => {
  const rnd = () => vHex(crypto.getRandomValues(new Uint8Array(32)));
  const params = encodeParams("ReplaceBackup", { pubSeed: rnd(), root: rnd() });
  const idx = Number(await S.net.pc.readContract({ address: S.wallet, abi: walletAbi, functionName: "nextIndex" }));
  refused("Everyday key tried to replace the backup", await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.everyday), address: S.wallet, functionName: "backup", args: [5, params, BigInt(idx), Array(67).fill(rnd()), S.ks.levels.slice(0, 8).map((l, h) => vHex(l[(idx >> h) ^ 1]))] }));
}));
$("#r-replay").addEventListener("click", () => busy(async () => {
  if (!S.last) return log("err", "Send something with the backup first, then try this.");
  refused(`The last backup signature (key ${S.last.s.index}) was sent again`, await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.gas), address: S.wallet, functionName: "backup", args: backupArgs(S.last.action, S.last.params, S.last.s) }));
}));
$("#r-reuse").addEventListener("click", () => busy(async () => {
  if (!S.last) return log("err", "Send something with the backup first, then try this.");
  const i = S.last.s.index, params = encodeParams("Send", { token: ETH_TOKEN.address, to: addr(), amount: parseEther("4") });
  try { ledger.signOnce({ seed: fromHex(S.keys.seed), chainId: 4663, wallet: S.wallet, root: S.ks.root, levels: S.ks.levels, chainNext: i + 1, action: "Send", params, resendIndex: i }); log("err", "This browser did NOT refuse to sign twice. This should not happen."); }
  catch (e) { if (!(e instanceof Refusal)) throw e; log("no", `This browser refused to sign a second message with backup key ${i}.`); tlog(`client refusal ${e.code} for key ${i}`); }
  const raw = rawSign(fromHex(S.keys.seed), 4663, 0, i, digestOf({ chainId: 4663, wallet: S.wallet, index: i, root: S.ks.root, action: "Send", params }), S.ks.levels);
  refused(`Forced through anyway (a test only): a second message with key ${i}`, await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.gas), address: S.wallet, functionName: "backup", args: backupArgs("Send", params, { index: i, ...raw }) }));
}));
$("#swap").addEventListener("click", () => busy(async () => {
  const fresh = generatePrivateKey(), old = S.keys.everyday;
  await backup("ReplaceEveryday", { everyday: privateKeyToAccount(fresh).address }, "The backup swapped in a new everyday key");
  S.keys.oldEveryday = old; S.keys.everyday = fresh;
  await S.net.fund(privateKeyToAccount(fresh).address, "1");
}));
$("#r-old").addEventListener("click", () => busy(async () => {
  if (!S.keys.oldEveryday) return log("err", "Swap in a new everyday key first, then try this.");
  refused("The old everyday key tried to pay 0.01 ETH", await refusalOf({ pc: S.net.pc, account: privateKeyToAccount(S.keys.oldEveryday), address: S.wallet, functionName: "spend", args: [ETH_TOKEN.address, addr(), parseEther("0.01")] }));
}));
$("#glass").addEventListener("click", () => busy(async () => {
  const N = S.net, thief = addr(), rescue = addr();
  const w = await readWallet(N.pc, S.wallet, [ETH_TOKEN]);
  const { params, s } = await signed("BreakGlass", { to: rescue, tokens: [] });
  const left = w.tokens[0].leftToday;
  if (left > 0n && w.everyday !== ETH_TOKEN.address) await everydaySpend({ pc: N.pc, wc: N.wc(S.keys.everyday), wallet: S.wallet, token: ETH_TOKEN.address, to: thief, amount: left });
  const tx = await sendBackup({ pc: N.pc, wc: N.wc(S.keys.gas), wallet: S.wallet, action: "BreakGlass", params, signed: s });
  S.last = { action: "BreakGlass", params, s };
  const [tb, rb] = await Promise.all([N.pc.getBalance({ address: thief }), N.pc.getBalance({ address: rescue })]);
  log("ok", `The thief got in first and took ${formatEther(tb)} ETH, today's limit. Then break glass moved ${formatEther(rb)} ETH to the rescue address and retired the everyday key.`);
  tlog(`thief ${formatEther(tb)} ETH; BreakGlass key ${s.index}, tx ${tx.hash.slice(0, 14)}…, gas ${tx.gasUsed.toLocaleString("en-US")}, rescue ${formatEther(rb)} ETH`);
  refused("The stolen everyday key tried to pay again", await refusalOf({ pc: N.pc, account: privateKeyToAccount(S.keys.everyday), address: S.wallet, functionName: "spend", args: [ETH_TOKEN.address, thief, 1n] }));
}));
$("#use-fork")?.addEventListener("click", () => {
  S.mode = S.mode === "fork" ? "tab" : "fork";
  S.keys = S.ks = S.wallet = S.last = null;
  $("#where").textContent = S.mode === "fork" ? "Local fork on this computer. Nothing is sent to the live chain." : TAB;
  $("#use-fork").textContent = S.mode === "fork" ? "Use the practice chain in this tab instead" : "Use the local fork instead";
  log("ok", S.mode === "fork" ? "Switched to the local fork. Start again at step 1." : "Switched to the practice chain in this tab. Start again at step 1.");
  show(0, false); enable();
});

(async () => {
  try {
    [S.cfg, S.vectors] = await Promise.all([api("/api/config"), api("/api/vectors")]);
    if (S.cfg.fork) { $("#fork-row").hidden = false; $("#fork-info").textContent = `A local fork is running on this server (block ${S.cfg.fork.head}).`; }
    await import("../../lib/practice-chain.mjs"); // warm the engine before the first click
    S.booting = false;
  } catch (e) {
    S.booting = false;
    tlog(`setup: ${e.message}`);
  }
  enable();
})();
