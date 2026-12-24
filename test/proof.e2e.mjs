// Browser test of /proof "Run the script in this tab" (no fork needed), compared with Foundry:
// 1. the browser runs the refusal script on the practice chain in the tab;
// 2. `forge test` runs the matching refusal tests in contracts/test/TwoLocks.t.sol, which must pass;
// 3. each refusal the browser saw must be the error that the forge test expects (its vm.expectRevert selector),
//    and the same answer as the recorded local-fork run in data/proof.json.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
const BASE = process.env.BASE || "http://127.0.0.1:5730", WIDTH = +(process.env.WIDTH || 1440);
const FORGE = { "over-limit": "test_refusal_everydayOverLimit", "everyday-replaces-backup": "test_refusal_everydayCannotReplaceBackup", replay: "test_refusal_replayedBackupSignature", "reused-key": "test_refusal_reusedOneTimeKey", "other-wallet": "test_refusal_signatureForAnotherWallet", "other-chain": "test_refusal_signatureForAnotherChain" };
const src = fs.readFileSync("contracts/test/TwoLocks.t.sol", "utf8");
const expected = (fn) => { const body = src.slice(src.indexOf(`function ${fn}(`)); return body.match(/TwoLocks\.(\w+)\.selector/)[1]; };

const browser = await chromium.launch({ channel: process.env.CHANNEL });
const page = await browser.newPage({ viewport: { width: WIDTH, height: 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
const t0 = Date.now();
await page.goto(BASE + "/proof");
await page.click("#replay");
await page.waitForFunction(() => document.querySelector("#replay-out")?.dataset.done, null, { timeout: 180000 });
const rows = await page.$$eval("#replay-out tbody tr", (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim())));
const done = await page.$eval("#replay-out", (e) => e.dataset.done), state = (await page.textContent("#replay-state")).trim();
const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
await browser.close();

const recorded = JSON.parse(fs.readFileSync("data/proof.json", "utf8")).rows;
const forgeOut = execFileSync("forge", ["test", "--match-test", Object.values(FORGE).join("|")], { cwd: "contracts", encoding: "utf8" });
const passed = (fn) => new RegExp(`\\[PASS\\] ${fn}\\(`).test(forgeOut);
let bad = 0;
console.log("refusal                    | in this tab      | forge test expects | forge | recorded run");
for (const [id, fn] of Object.entries(FORGE)) {
  const rec = recorded.find((r) => r.id === id);
  const row = rows.find((r) => r[0] === rec.title);
  const tab = row?.[1].match(/refused\s*(\w+)/)?.[1];
  const ok = tab === expected(fn) && passed(fn) && rec.result === tab;
  if (!ok) bad++;
  console.log(`${id.padEnd(26)} | ${String(tab).padEnd(16)} | ${expected(fn).padEnd(18)} | ${passed(fn) ? "PASS " : "FAIL "} | ${rec.result}${ok ? "" : "   <-- MISMATCH"}`);
}
console.log(`rows in tab: ${rows.length}; page says: ${state}`);
console.log(`width ${WIDTH}; console errors: ${errors.length}; horizontal scroll: ${wide}; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (bad || errors.length || done !== "match" || rows.length !== 11 || wide) { console.error("PROOF E2E FAILED", errors); process.exit(1); }
console.log("PROOF E2E PASSED");
