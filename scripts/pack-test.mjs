// Installs web/dl/twolocks-<v>.tgz into a fresh empty folder and runs every CLI command from there:
// --help, --version, verify, new, then status / drill / drill --onchain --send / restore / verify --signed on the
// LOCAL FORK (needs `npm run fork`). Output goes to stdout and data/pack-test.txt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync, execFileSync } from "node:child_process";
const tgz = fs.readdirSync("web/dl").find((f) => /^twolocks-\d.*\.tgz$/.test(f));
if (!tgz) throw new Error("no package: run node scripts/pack.mjs first");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twolocks-pkg-")), log = [];
const say = (s) => { console.log(s); log.push(s); };
say(`empty folder: ${path.basename(dir)} (in the temp dir), files before install: ${fs.readdirSync(dir).length}`);
say("$ npm install " + tgz);
say(execSync(`npm install --no-audit --no-fund "${path.resolve("web/dl", tgz)}"`, { cwd: dir, encoding: "utf8" }).trim());
const shim = path.join(dir, "node_modules", ".bin", process.platform === "win32" ? "twolocks.cmd" : "twolocks");
const run = (args) => { say("$ twolocks " + args); try { say(execSync(`"${shim}" ${args}`, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()); return 0; } catch (e) { say((e.stdout + e.stderr).trim()); return e.status; } };
const pj = JSON.parse(fs.readFileSync(path.join(dir, "node_modules/twolocks/package.json"), "utf8"));
say(`installed: ${pj.name}@${pj.version}, engines ${pj.engines.node}, install scripts: ${pj.scripts ? Object.keys(pj.scripts).join(",") : "none"}, dependencies: ${Object.keys(pj.dependencies ?? {}).length}`);
let bad = 0;
bad += run("--version") !== 0;
bad += run("--help") !== 0;
bad += run("verify") !== 0;
bad += run("new --out practice-backup.json") !== 0;
bad += run("bogus") !== 2;
say("$ node -e \"import('twolocks')\" (library entry)");
say(execFileSync("node", ["--input-type=module", "-e", "const t = await import('twolocks'); console.log('exports:', Object.keys(t).length, 'CHAIN_ID', t.CHAIN_ID, 'KEYS', t.KEYS)"], { cwd: dir, encoding: "utf8" }).trim());
say("$ test/cli.fork.mjs against the installed package (status, drill, drill --onchain --send, restore, verify --signed)");
try {
  say(execFileSync("node", ["test/cli.fork.mjs"], { encoding: "utf8", env: { ...process.env, TWOLOCKS_CLI: path.join(dir, "node_modules/twolocks/dist/cli.mjs"), TWOLOCKS_CWD: dir } }).trim());
} catch (e) { bad++; say((e.stdout ?? "") + (e.stderr ?? "")); }
fs.mkdirSync("data", { recursive: true });
fs.writeFileSync("data/pack-test.txt", log.join("\n") + "\n");
fs.rmSync(dir, { recursive: true, force: true });
say(bad ? `PACK TEST FAILED (${bad})` : "PACK TEST PASSED");
process.exit(bad ? 1 : 0);
