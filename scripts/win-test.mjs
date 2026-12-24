// Tests the portable Windows zip from an empty folder: extract, run "Start Twolocks.cmd" (the double-click path)
// with the browser step switched off, wait for the server, run the browser e2e practice flow against it, then stop
// the whole process tree by PID and delete the folder. Output: stdout and data/win-test.txt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
const zip = path.resolve("web/dl/twolocks-practice-windows.zip"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "twolocks-win-")), log = [];
const say = (s) => { console.log(s); log.push(s); };
const TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
say(`empty folder, files before: ${fs.readdirSync(dir).length}`);
execFileSync(TAR, ["-x", "-f", zip], { cwd: dir });
const root = path.join(dir, "Twolocks-practice");
say("extracted: " + fs.readdirSync(root).join(", "));
// no Node or Foundry on PATH: the app must use its bundled runtime. NoDefaultCurrentDirectoryInExePath (set by some
// shells) is dropped so cmd behaves as it does after a double click in Explorer.
const env = { ...process.env, TWOLOCKS_NO_BROWSER: "1" };
for (const k of Object.keys(env)) if (/^(path|nodefaultcurrentdirectoryinexepath)$/i.test(k)) delete env[k];
env.Path = "C:\\Windows\\System32;C:\\Windows";
if (process.argv.includes("--offline")) env.TWOLOCKS_OFFLINE = "1";
const out = fs.openSync(path.join(dir, "console.txt"), "w");
const cmd = spawn("cmd.exe", ["/d", "/s", "/c", `""${path.join(root, "Start Twolocks.cmd")}""`], { cwd: root, env, stdio: ["ignore", out, out], windowsHide: true, windowsVerbatimArguments: true });
say(`started "Start Twolocks.cmd" (cmd pid ${cmd.pid})`);
let run = null;
for (let i = 0; i < 240 && !run; i++) { await new Promise((r) => setTimeout(r, 500)); try { run = JSON.parse(fs.readFileSync(path.join(root, "app", "data", "running.json"), "utf8")); } catch {} }
let ok = false;
try {
  if (!run) throw new Error("the app did not start in 120 s:\n" + fs.readFileSync(path.join(dir, "console.txt"), "utf8"));
  say(fs.readFileSync(path.join(dir, "console.txt"), "utf8").trim());
  const cfg = await (await fetch(run.url + "/api/config")).json();
  say(`/api/config: fork = ${cfg.fork?.label}, factory ${cfg.fork?.factory}`);
  say("e2e practice flow against the unzipped app:");
  say(execFileSync("node", ["test/app.e2e.mjs"], { encoding: "utf8", env: { ...process.env, BASE: run.url } }).trim());
  ok = true;
} catch (e) { say(String(e.stdout ?? "") + String(e.stderr ?? "") + (e.stdout ? "" : e.message)); }
finally {
  try { execFileSync("taskkill", ["/PID", String(cmd.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
  await new Promise((r) => setTimeout(r, 1500));
  const left = run ? [run.anvil, run.server, run.launcher].filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } }) : [];
  say(`stopped the tree of cmd pid ${cmd.pid}; still running afterwards: ${left.length ? left.join(",") : "none"}`);
  fs.closeSync(out);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { say("could not delete temp folder yet: " + e.code); }
}
fs.writeFileSync("data/win-test.txt", log.join("\n") + "\n");
say(ok ? "WINDOWS ZIP TEST PASSED" : "WINDOWS ZIP TEST FAILED");
process.exit(ok ? 0 : 1);
