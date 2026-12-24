// Browser end-to-end run of /app practice mode. Needs `npm start` only: by default the wallet runs on the practice
// chain inside the tab, so NO fork has to be running. MODE=fork switches to the local fork (needs `npm run fork`).
// WIDTH sets the viewport (1440 default; 390 for a phone). Fails on any console error, any "Problem" line in the
// plain record, a refusal that did not happen, or chain words (fork, RPC, revert) in the main view.
import { chromium } from "playwright-core";
const BASE = process.env.BASE || "http://127.0.0.1:5730", MODE = process.env.MODE || "tab", WIDTH = +(process.env.WIDTH || 1440);
const browser = await chromium.launch({ channel: process.env.CHANNEL });
const page = await browser.newPage({ viewport: { width: WIDTH, height: WIDTH < 600 ? 844 : 900 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", async (r) => { if (r.status() >= 400 && !r.url().endsWith("favicon.ico")) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(BASE + "/app");
await page.waitForFunction(() => !document.querySelector("#make").disabled, null, { timeout: 30000 });
const where = (await page.locator("#where").textContent()).trim();
if (MODE === "fork") {
  await page.locator("#tech summary").click();
  await page.waitForSelector("#use-fork", { state: "visible", timeout: 5000 });
  await page.click("#use-fork");
}
// the page shows one step at a time; open the step that holds the button first
const SCREEN = { "#make": 0, "#create": 1, "#spend": 2, "#r-limit": 2, "#r-backup": 2, "#big": 3, "#r-replay": 3, "#r-reuse": 3, "#limit": 3, "#drill": 4, "#drill-chain": 4, "#wait": 4, "#swap": 5, "#r-old": 5, "#glass": 6 };
const click = async (id, wait = 120000) => {
  const n = await page.locator("#log li:not(.empty)").count();
  await page.click(`[data-go="${SCREEN[id]}"]`);
  process.stdout.write(`step ${id} ... `);
  await page.click(id);
  await page.waitForFunction((n) => document.querySelectorAll("#log li:not(.empty)").length > n && document.body.dataset.busy === "0", n, { timeout: wait });
  return (await page.locator("#log li").first().textContent()).trim();
};
const t0 = Date.now();
const steps = [["#make", "Done"], ["#create", "Done"], ["#spend", "Done"], ["#r-limit", "Refused"], ["#r-backup", "Refused"], ["#big", "Done"], ["#r-replay", "Refused"], ["#r-reuse", "Refused"], ["#limit", "Done"],
  ["#drill", "Done"], ["#drill-chain", "Done"], ["#wait", "Done"], ["#swap", "Done"], ["#r-old", "Refused"], ["#glass", "Refused"]];
const out = [];
for (const [id, expect] of steps) {
  const line = await click(id);
  console.log("ok");
  out.push(`${id}: ${line.replace(/\s+/g, " ").slice(0, 160)}`);
  if (/^Problem/.test(line)) { console.log((await page.locator("#tlog").allTextContents()).slice(0, 3), errors.slice(-5)); throw new Error(`${id} logged a problem: ${line}`); }
  if (!line.startsWith(expect)) throw new Error(`${id} expected "${expect}": ${line}`);
}
const status = await page.locator("#status").innerText();
const sentence = await page.locator("#sentence").innerText();
if (!/old everyday key is retired/.test(sentence)) throw new Error("status sentence should say the everyday key is retired: " + sentence);
const all = (await page.locator("#log li").allTextContents()).join("\n");
if (!/Last drill: 3 days ago/.test(status)) throw new Error("status should say last drill 3 days ago: " + status);
if (!/retired/.test(status)) throw new Error("everyday key should be retired");
if (/did NOT refuse/.test(all)) throw new Error("something was not refused");
const thief = all.match(/took ([\d.]+) ETH, today's limit/)?.[1];
if (thief !== "1") throw new Error("the thief should take exactly today's limit (1 ETH after the limit change): " + thief);
// plain words: no chain jargon in the main view (the details block is closed in tab mode)
const main = await page.evaluate(() => [...document.querySelectorAll(".app-head, #sentence, #next, .screens, .side > div")].map((e) => e.innerText).join("\n"));
const jargon = main.match(/\b(fork|RPC|revert(ed)?|calldata|nonce|0x[0-9a-f]{8,})\b/i);
if (MODE === "tab" && jargon) throw new Error(`chain jargon in the main view: "${jargon[0]}"`);
const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
if (wide) throw new Error("horizontal scroll at " + WIDTH);
const refusedCount = (all.match(/^Refused/gm) || []).length;
console.log(out.join("\n"));
console.log(`mode ${MODE} (${where}); width ${WIDTH}; refusals seen: ${refusedCount}; console errors: ${errors.length}; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }
