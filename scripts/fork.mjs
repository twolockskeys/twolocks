// Starts a LOCAL FORK of Robinhood Chain with anvil and deploys TwoLocksFactory on it. Nothing touches the live chain.
//   node scripts/fork.mjs          start (writes data/fork.json with the anvil PID), keeps running
//   node scripts/fork.mjs --stop   stop the anvil recorded in data/fork.json (by PID)
import fs from "node:fs";
import { spawn } from "node:child_process";
import { publicClient, RPCS } from "../lib/chain.mjs";
import { deployFactory, refreshFork } from "../lib/forkutil.mjs";
const FILE = "data/fork.json", PORT = +(process.env.FORK_PORT || 8546), RPC = `http://127.0.0.1:${PORT}`;

if (process.argv.includes("--stop")) {
  const f = fs.existsSync(FILE) && JSON.parse(fs.readFileSync(FILE, "utf8"));
  if (f?.pid) { try { process.kill(f.pid); console.log("stopped anvil pid", f.pid); } catch { console.log("anvil pid", f.pid, "was not running"); } }
  if (f) fs.writeFileSync(FILE, JSON.stringify({ ...f, stopped: new Date().toISOString() }, null, 2));
  process.exit(0);
}
if (process.argv.includes("--refresh")) {
  const f = JSON.parse(fs.readFileSync(FILE, "utf8"));
  const n = await refreshFork(f);
  fs.writeFileSync(FILE, JSON.stringify(n, null, 2));
  console.log(`re-forked at the latest block ${n.forkBlock}, factory ${n.factory}`);
  process.exit(0);
}
const upstream = process.env.FORK_UPSTREAM || RPCS[0];
const anvil = spawn("anvil", ["--fork-url", upstream, "--port", String(PORT), "--host", "127.0.0.1", "--chain-id", "4663", "--silent"], { stdio: "ignore", detached: process.argv.includes("--detach") });
const pc = publicClient(RPC);
for (let i = 0; ; i++) {
  try { await pc.getBlockNumber(); break; } catch { if (i > 60) { anvil.kill(); throw new Error("anvil did not start"); } await new Promise((r) => setTimeout(r, 500)); }
}
const info = { label: "local fork", rpc: RPC, chainId: 4663, upstream, ...(await deployFactory(RPC)), pid: anvil.pid, started: new Date().toISOString() };
fs.mkdirSync("data", { recursive: true });
fs.writeFileSync(FILE, JSON.stringify(info, null, 2));
console.log(`local fork of Robinhood Chain on ${RPC} (anvil pid ${anvil.pid}), factory ${info.factory}`);
if (process.argv.includes("--detach")) { anvil.unref(); process.exit(0); }
process.on("SIGINT", () => { anvil.kill(); process.exit(0); });
