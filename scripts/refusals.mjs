// Refusals as proof, scripted and replayable on the LOCAL FORK (start it with `npm run fork`).
// Fresh keys every run. Writes data/proof.json; every row is labelled "local fork".
// The same script (lib/replay.mjs) also runs in the browser on /proof, on the practice chain in the tab.
import fs from "node:fs";
import { http } from "viem";
import { refreshFork } from "../lib/forkutil.mjs";
import { replay } from "../lib/replay.mjs";

// re-fork at the latest block first: the public RPCs keep only recent state, so an older fork goes stale
const fork = await refreshFork(JSON.parse(fs.readFileSync("data/fork.json", "utf8")));
fs.writeFileSync("data/fork.json", JSON.stringify(fork, null, 2));
const r = await replay({ transport: http(fork.rpc), factory: fork.factory, label: "local fork", pollingInterval: 200, onRow: (x) => console.log(x.kind.padEnd(7), x.title, "->", x.result) });
const { bad, ...rest } = r;
const out = { note: "Fresh keys every run. Not the live chain.", forkOf: "Robinhood Chain (4663)", forkBlock: fork.forkBlock, ...rest };
fs.writeFileSync("data/proof.json", JSON.stringify(out, null, 2));
console.log(bad ? `UNEXPECTED: ${bad} row(s)` : `all ${r.rows.length} rows as expected`);
process.exit(bad ? 1 : 0);
