#!/usr/bin/env node
// twolocks CLI (unpublished). Reads the chain; signs only on this machine; never asks for an existing seed or key.
//   twolocks status <wallet> [--rpc URL]
//   twolocks drill  <wallet> --backup FILE [--rpc URL] [--ledger FILE] [--onchain [--send]]
//   twolocks verify [--signed FILE]
//   twolocks new    --out FILE [--chain 4663] [--account 0]      make a fresh backup file (practice or real)
//   twolocks restore <wallet> --backup FILE [--rpc URL] [--ledger FILE]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWalletClient, http, isAddress, getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { publicClient, readWallet, robinhood, CHAIN_ID, walletAbi } from "../lib/chain.mjs";
import { fromHex, toHex, randomBytes } from "../lib/bytes.mjs";
import { readBackupFile, makeBackupFile, newSeed } from "../lib/backup.mjs";
import { buildKeySet } from "../lib/keys.mjs";
import { localDrill, daysSince, ONCHAIN } from "../lib/drill.mjs";
import { createLedger, Refusal } from "../lib/ledger.mjs";
import { digestOf, encodeParams } from "../lib/digest.mjs";
import { leafFromSig, rootFrom, sign, publicLeaf } from "../lib/wots.mjs";
import { sendBackup, backupArgs } from "../lib/ops.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2), cmd = argv[0];
const flag = (n) => argv.includes("--" + n);
const opt = (n, d) => { const i = argv.indexOf("--" + n); return i > 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const pos = argv.slice(1).find((a) => !a.startsWith("--") && !argv[argv.indexOf(a) - 1]?.startsWith("--"));
const out = (s = "") => process.stdout.write(s + "\n");
const fail = (m, code = 1) => { process.stderr.write("twolocks: " + m + "\n"); process.exit(code); };
const isLocal = (u) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(u ?? "");
const fileStorage = (f) => ({ read: () => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null), write: (o) => { fs.writeFileSync(f + ".tmp", JSON.stringify(o, null, 1)); fs.renameSync(f + ".tmp", f); } });
// eslint-disable-next-line no-undef
const VERSION = typeof __TWOLOCKS_VERSION__ === "string" ? __TWOLOCKS_VERSION__ : JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const vectors = () => JSON.parse(fs.readFileSync(path.join(ROOT, "vectors", "test-vectors.json"), "utf8"));
const walletArg = () => { if (!pos || !isAddress(pos, { strict: false })) fail("give the wallet address (0x + 40 hex)"); return getAddress(pos); };

async function status() {
  const rpc = opt("rpc"), pc = publicClient(rpc), w = await readWallet(pc, walletArg());
  out(`TWOLOCKS wallet ${w.wallet}  (chain ${w.chainId}, block ${w.block}${isLocal(rpc) ? ", LOCAL FORK" : ""})`);
  out(`everyday key   ${w.everyday === "0x0000000000000000000000000000000000000000" ? "retired (break glass was used, or frozen)" : w.everyday}`);
  out(`backup keys    ${w.keysLeft} of 256 left (next index ${w.nextIndex})`);
  const d = daysSince(w.lastDrill, w.time);
  out(`last drill     ${d === null ? "never on chain" : d === 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`}`);
  out(`\ntoken   balance           daily limit        left today (UTC day ${w.today})`);
  for (const t of w.tokens) if (t.limit > 0n || (t.balance ?? 0n) > 0n) out(`${t.symbol.padEnd(7)} ${String(t.fmt.balance ?? "?").padEnd(17)} ${t.fmt.limit.padEnd(18)} ${t.fmt.leftToday}`);
  return w;
}

async function drill() {
  const f = opt("backup"); if (!f) fail("--backup FILE is required");
  const rpc = opt("rpc"), pc = publicClient(rpc), wallet = walletArg(), w = await readWallet(pc, wallet, []);
  const ledger = createLedger(fileStorage(opt("ledger", "twolocks-ledger.json")));
  const text = fs.readFileSync(f, "utf8");
  const r = localDrill({ backup: text, onchain: w, ledger: ledger.status({ chainId: w.chainId, wallet, root: w.root, chainNext: w.nextIndex }), vectors: vectors(), onProgress: (n, t) => process.stderr.write(`\rrebuilding keys ${n}/${t}`) });
  process.stderr.write("\r" + " ".repeat(30) + "\r");
  out(`LOCAL DRILL for ${wallet}  (uses no key, moves nothing)`);
  for (const c of r.checks) out(`  ${c.result.toUpperCase().padEnd(4)}  ${c.name}: ${c.detail}\n        finds: ${c.finds}`);
  out(`last on-chain drill: ${r.lastDrillDays === null ? "never" : r.lastDrillDays === 0 ? "today" : r.lastDrillDays + " days ago"}`);
  out("What a drill cannot show:"); for (const c of r.cannot) out("  - " + c);
  if (!r.ok) fail("drill FAILED: do not rely on this backup until the failed check is fixed", 3);
  if (!flag("onchain")) return out("\nLocal drill passed. For an on-chain drill add --onchain (uses 1 of the 256 keys, costs gas, records the date).");
  const b = readBackupFile(text), ks = buildKeySet(fromHex(b.seed), b.chainId, b.account);
  const params = encodeParams("Drill");
  let signed;
  try { signed = ledger.signOnce({ seed: fromHex(b.seed), chainId: w.chainId, account: b.account, wallet, root: w.root, levels: ks.levels, chainNext: w.nextIndex, action: "Drill", params }); }
  catch (e) { if (e instanceof Refusal) fail(`refused (${e.code}): ${e.message}`, 4); throw e; }
  const call = { wallet, chainId: w.chainId, function: "backup", action: "Drill", index: signed.index, digest: signed.digest, args: backupArgs("Drill", params, signed).map((a) => (typeof a === "bigint" ? a.toString() : a)) };
  const file = `drill-${signed.index}.signed.json`;
  fs.writeFileSync(file, JSON.stringify(call, null, 1));
  out(`\n${ONCHAIN.name}: key ${signed.index} signed a Drill. Saved ${file}; any wallet can send it (it moves nothing).`);
  if (!flag("send")) return;
  if (!isLocal(rpc)) fail("--send works only against a local fork (--rpc http://127.0.0.1:...). Send the saved call with your own wallet.");
  const gasKey = opt("gas-key") ?? fail("--gas-key (a throwaway local-fork key that pays gas) is required with --send");
  const wc = createWalletClient({ account: privateKeyToAccount(gasKey), chain: robinhood(rpc), transport: http(rpc) });
  const tx = await sendBackup({ pc, wc, wallet, action: "Drill", params, signed });
  out(`sent on the local fork: ${tx.hash} (${tx.status}, gas ${tx.gasUsed})`);
}

async function verify() {
  const vs = vectors(); let bad = 0;
  for (const v of vs) {
    const seed = fromHex(v.seed);
    const ks = { pubSeed: null };
    const { pubSeedOf, secretKey } = await import("../lib/keys.mjs");
    ks.pubSeed = toHex(pubSeedOf(seed, v.chainId, v.account));
    const okPs = ks.pubSeed === v.pubSeed;
    const okLeaves = Object.entries(v.leaves).every(([i, l]) => toHex(publicLeaf(secretKey(seed, v.chainId, v.account, +i), +i, fromHex(ks.pubSeed))) === l);
    const sig = sign(fromHex(v.sign.digest), secretKey(seed, v.chainId, v.account, v.sign.index), v.sign.index, fromHex(ks.pubSeed));
    const okSig = sig.every((s, i) => s === v.sign.sig[i]);
    const okVerify = toHex(leafFromSig(fromHex(v.sign.digest), v.sign.sig, fromHex(ks.pubSeed), v.sign.index)) === toHex(publicLeaf(secretKey(seed, v.chainId, v.account, v.sign.index), v.sign.index, fromHex(ks.pubSeed)));
    const ok = okPs && okLeaves && okSig && okVerify; if (!ok) bad++;
    out(`${ok ? "PASS" : "FAIL"}  test vector ${v.name}: pubSeed ${okPs ? "ok" : "DIFFERS"}, leaves ${okLeaves ? "ok" : "DIFFER"}, signature ${okSig ? "ok" : "DIFFERS"}, verify ${okVerify ? "ok" : "FAILS"}`);
  }
  const sf = opt("signed");
  if (sf) {
    const c = JSON.parse(fs.readFileSync(sf, "utf8")), rpc = opt("rpc"), pc = publicClient(rpc);
    const st = await pc.readContract({ address: c.wallet, abi: walletAbi, functionName: "state" });
    const [, pubSeed, root, nextIndex] = st, [action, params, index, sig, pth] = c.args;
    const digest = digestOf({ chainId: c.chainId, wallet: c.wallet, index: Number(index), root, action: ["Drill", "Send", "SetLimit", "ReplaceEveryday", "BreakGlass", "ReplaceBackup"][Number(action)], params });
    const ok = toHex(rootFrom(leafFromSig(fromHex(digest), sig, fromHex(pubSeed), Number(index)), Number(index), pth)) === root.toLowerCase();
    if (!ok) bad++;
    out(`${ok ? "PASS" : "FAIL"}  signed call ${sf}: key ${index} ${ok ? "verifies under the wallet's root" : "does NOT verify"}${Number(index) < Number(nextIndex) ? " (but that key is already used on chain)" : ""}`);
  }
  if (bad) fail(`${bad} check(s) failed`, 3);
  out("all checks passed");
}

async function create() {
  const f = opt("out") ?? fail("--out FILE is required");
  if (fs.existsSync(f)) fail(`${f} exists; not overwriting a backup file`);
  const seed = newSeed();
  const { file } = makeBackupFile({ seed, chainId: Number(opt("chain", CHAIN_ID)), account: Number(opt("account", 0)), onProgress: (n, t) => process.stderr.write(`\rbuilding keys ${n}/${t}`) });
  process.stderr.write("\n");
  fs.writeFileSync(f, JSON.stringify(file, null, 1), { mode: 0o600 });
  out(`new backup file ${f} (made on this machine)\nroot ${file.root}\npubSeed ${file.pubSeed}\nKeep it offline. Whoever has this file controls the wallet. Run a drill after you set the wallet up.`);
}

async function restore() {
  const f = opt("backup") ?? fail("--backup FILE is required");
  const b = readBackupFile(fs.readFileSync(f, "utf8")), pc = publicClient(opt("rpc")), wallet = walletArg();
  const w = await readWallet(pc, wallet, []);
  const ks = buildKeySet(fromHex(b.seed), b.chainId, b.account);
  if (ks.root.toLowerCase() !== w.root.toLowerCase()) fail("this backup file does not match the wallet's key set", 3);
  const r = createLedger(fileStorage(opt("ledger", "twolocks-ledger.json"))).restore({ chainId: w.chainId, wallet, root: w.root, chainNext: w.nextIndex });
  out(`restored: next signature uses key ${r.floor} (skipped ${r.skipped} keys an old device might have signed)`);
}

const HELP = `twolocks ${VERSION}: a wallet with an everyday key and a hash-based backup key. Not audited.
Reads the chain; signs only on this machine; never asks for an existing seed phrase or private key.

  twolocks status  <wallet> [--rpc URL]
  twolocks drill   <wallet> --backup FILE [--rpc URL] [--ledger FILE] [--onchain [--send --gas-key KEY]]
  twolocks verify  [--signed FILE] [--rpc URL]
  twolocks new     --out FILE [--chain 4663] [--account 0]    make a fresh backup file (practice or real)
  twolocks restore <wallet> --backup FILE [--rpc URL] [--ledger FILE]

Without --rpc it reads Robinhood Chain (chain id 4663) through public RPCs. --send works only with a local RPC (127.0.0.1).`;
const CMDS = { status, drill, verify, new: create, restore };
if (cmd === "--version" || cmd === "-v") { out(VERSION); process.exit(0); }
if (!CMDS[cmd]) { out(HELP); process.exit(cmd && cmd !== "--help" && cmd !== "-h" && cmd !== "help" ? 2 : 0); }
CMDS[cmd]().catch((e) => fail(e.shortMessage || e.message));
