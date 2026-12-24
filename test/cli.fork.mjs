// CLI end to end on the LOCAL FORK: new backup -> wallet -> status -> drill (local, then on-chain with --send) ->
// restore (skip 16) -> verify --signed. Needs `npm run fork`. Re-forks first because the public RPC keeps little history.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createWalletClient, http, parseEther, toHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { publicClient, robinhood, ETH_TOKEN } from "../lib/chain.mjs";
import { refreshFork } from "../lib/forkutil.mjs";
import { fromHex } from "../lib/bytes.mjs";
import { buildKeySet } from "../lib/keys.mjs";
import { readBackupFile } from "../lib/backup.mjs";
import { createLedger } from "../lib/ledger.mjs";
import { createWallet } from "../lib/ops.mjs";

const fork = await refreshFork(JSON.parse(fs.readFileSync("data/fork.json", "utf8")));
fs.writeFileSync("data/fork.json", JSON.stringify(fork, null, 2));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twolocks-cli-")), bf = path.join(dir, "backup.json"), lf = path.join(dir, "ledger.json"), lf2 = path.join(dir, "ledger2.json");
// TWOLOCKS_CLI / TWOLOCKS_CWD let scripts/pack-test.mjs run the same checks against the installed npm package
const BIN = process.env.TWOLOCKS_CLI ? path.resolve(process.env.TWOLOCKS_CLI) : path.resolve("cli/twolocks.mjs"), CWD = process.env.TWOLOCKS_CWD ? path.resolve(process.env.TWOLOCKS_CWD) : process.cwd();
const cli = (...a) => { try { return execFileSync("node", [BIN, ...a], { encoding: "utf8", cwd: CWD, stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return Object.assign(new String(e.stdout + e.stderr), { code: e.status }); } };
const pc = publicClient(fork.rpc), gasPk = generatePrivateKey(), gas = createWalletClient({ account: privateKeyToAccount(gasPk), chain: robinhood(fork.rpc), transport: http(fork.rpc) });
await pc.request({ method: "anvil_setBalance", params: [gas.account.address, toHex(parseEther("1"))] });

console.log(cli("new", "--out", bf).split("\n")[0]);
const b = readBackupFile(fs.readFileSync(bf, "utf8")), ks = buildKeySet(fromHex(b.seed), 4663, 0);
const { wallet } = await createWallet({ pc, wc: gas, factory: fork.factory, everyday: privateKeyToAccount(generatePrivateKey()).address, keySet: ks, limits: [{ token: ETH_TOKEN.address, limit: parseEther("0.5") }] });
await pc.request({ method: "anvil_setBalance", params: [wallet, toHex(parseEther("3"))] });
// this device created it: register it in the CLI ledger
createLedger({ read: () => (fs.existsSync(lf) ? JSON.parse(fs.readFileSync(lf, "utf8")) : null), write: (o) => fs.writeFileSync(lf, JSON.stringify(o)) }).register({ chainId: 4663, wallet, root: ks.root });
const rpc = ["--rpc", fork.rpc];

let o = cli("status", wallet, ...rpc); console.log(o); assert.match(o, /256 of 256 left/); assert.match(o, /never on chain/);
o = cli("drill", wallet, "--backup", bf, ...rpc, "--ledger", lf); assert.match(o, /Local drill passed/); assert.doesNotMatch(o, /FAIL /);
console.log(o.split("\n").slice(0, 7).join("\n"));
o = cli("drill", wallet, "--backup", bf, ...rpc, "--ledger", lf, "--onchain", "--send", "--gas-key", gasPk); console.log(o.split("\n").slice(-3).join("\n")); assert.match(o, /sent on the local fork: 0x[0-9a-f]+ \(success/);
o = cli("status", wallet, ...rpc); assert.match(o, /255 of 256 left/); assert.match(o, /last drill +today/);
// --send refuses a non-local RPC
o = cli("drill", wallet, "--backup", bf, "--rpc", "https://rpc.mainnet.chain.robinhood.com", "--ledger", lf2, "--onchain", "--send");
assert.notEqual(o.code ?? 0, 0);
// a second device with no ledger is refused until it restores, then skips 16 keys
o = cli("drill", wallet, "--backup", bf, ...rpc, "--ledger", lf2, "--onchain"); assert.match(String(o), /UNKNOWN_WALLET/);
o = cli("restore", wallet, "--backup", bf, ...rpc, "--ledger", lf2); console.log(o.trim()); assert.match(o, /uses key 17/);
o = cli("drill", wallet, "--backup", bf, ...rpc, "--ledger", lf2, "--onchain"); assert.match(o, /key 17 signed a Drill/);
o = cli("verify", "--signed", "drill-17.signed.json", ...rpc); console.log(o.trim()); assert.match(o, /PASS +signed call/);
// a wrong backup file fails the rebuild check
cli("new", "--out", path.join(dir, "other.json"));
o = cli("drill", wallet, "--backup", path.join(dir, "other.json"), ...rpc, "--ledger", lf); assert.match(String(o), /FAIL +Rebuild/); assert.equal(o.code, 3);
for (const f of ["drill-0.signed.json", "drill-17.signed.json"]) fs.rmSync(path.join(CWD, f), { force: true });
fs.rmSync(dir, { recursive: true, force: true });
console.log(`CLI on local fork: all assertions passed (${BIN})`);
