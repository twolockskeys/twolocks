// Portable practice app launcher (Windows zip). Starts anvil (a LOCAL FORK of Robinhood Chain, or a blank local chain
// when no public RPC answers), deploys the factory, starts the Twolocks server on 127.0.0.1 and opens the browser.
// Nothing is sent to the live chain. Closing the window stops everything.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { RPCS } from "../lib/chain.mjs";
import { deployFactory } from "../lib/forkutil.mjs";

const APP = path.dirname(fileURLToPath(import.meta.url)), RUNTIME = path.join(APP, "..", "runtime"), DATA = path.join(APP, "data");
const exe = (n) => (fs.existsSync(path.join(RUNTIME, n + ".exe")) ? path.join(RUNTIME, n + ".exe") : n);
const kids = [];
const stop = () => { for (const k of kids) try { k.kill(); } catch {} };
process.on("exit", stop);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(s, () => process.exit(0));
const say = (s) => console.log(s);
const free = (port) => new Promise((ok) => { const srv = net.createServer().once("error", () => ok(false)).once("listening", () => srv.close(() => ok(true))).listen(port, "127.0.0.1"); });
async function port(from) { for (let p = from; p < from + 50; p++) if (await free(p)) return p; throw new Error("no free port near " + from); }
async function up(rpc, ms) {
  const t = Date.now() + ms;
  while (Date.now() < t) {
    try { const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}', signal: AbortSignal.timeout(2000) }); if ((await r.json()).result) return true; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
function anvil(args) { const a = spawn(exe("anvil"), args, { stdio: "ignore", windowsHide: true }); kids.push(a); return a; }

say("Twolocks practice (local). Not audited. Practice money only; nothing reaches the live chain.\n");
fs.mkdirSync(DATA, { recursive: true });
const fport = await port(8546), RPC = `http://127.0.0.1:${fport}`;
let chain = null, upstream = null, label = "local fork";
for (const u of process.env.TWOLOCKS_OFFLINE ? [] : RPCS) {
  say(`Starting a local fork of Robinhood Chain from ${new URL(u).host} ...`);
  const a = anvil(["--fork-url", u, "--port", String(fport), "--host", "127.0.0.1", "--chain-id", "4663", "--silent"]);
  if (await up(RPC, 30000)) { chain = a; upstream = u; break; }
  a.kill(); say("  no answer, trying the next one");
}
if (!chain) {
  label = "local test chain (offline, not a fork)";
  say("No public RPC answered. Starting a blank local test chain instead (practice still works, ETH only).");
  chain = anvil(["--port", String(fport), "--host", "127.0.0.1", "--chain-id", "4663", "--silent"]);
  if (!(await up(RPC, 20000))) throw new Error("anvil did not start");
}
const info = { label, rpc: RPC, chainId: 4663, upstream, ...(await deployFactory(RPC)), pid: chain.pid, started: new Date().toISOString() };
fs.writeFileSync(path.join(DATA, "fork.json"), JSON.stringify(info, null, 2));
const sport = await port(5730), URL_ = `http://127.0.0.1:${sport}`;
const srv = spawn(process.execPath, [path.join(APP, "server", "server.mjs")], { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, PORT: String(sport), HOST: "127.0.0.1", DATA_DIR: DATA }, windowsHide: true });
kids.push(srv);
srv.on("exit", (c) => { say("server stopped (" + c + ")"); process.exit(1); });
for (let i = 0; i < 60; i++) { try { if ((await fetch(URL_ + "/healthz")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
say(`\nReady: ${URL_}/app  (${label}, block ${info.forkBlock + 1})`);
if (!process.env.TWOLOCKS_NO_BROWSER) spawn("cmd", ["/c", "start", "", URL_ + "/app"], { stdio: "ignore", windowsHide: true, detached: true }).unref();
say("Leave this window open while you practise. Close it (or press Ctrl+C) to stop Twolocks.");
fs.writeFileSync(path.join(DATA, "running.json"), JSON.stringify({ url: URL_, launcher: process.pid, anvil: chain.pid, server: srv.pid }));
