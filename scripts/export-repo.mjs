// Copies the publishable tree into repo/twolocks/ (ready for `git init` + push; no remote is created here), scans it
// for secrets and private paths, and with --zip writes web/dl/twolocks-source-<v>.zip from it.
// Whitelist, not blacklist: only the paths below are copied.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

const OUT = path.join("repo", "twolocks");
const INCLUDE = ["README.md", "LICENSE", "LARP-AUDIT.md", "package.json", "package-lock.json", ".gitignore", "brand.json",
  "cli", "contracts", "docs", "lib", "logos-orb", "pkg-src", "scripts", "server", "test", "vectors", "web", "web-src", "win-src", "repo/LAYOUT.md"];
const SKIP = [/(^|[\\/])\.git([\\/]|$)/, /^contracts[\\/](out|cache)([\\/]|$)/, /^web[\\/](dl|js)([\\/]|$)/, /__pycache__/, /\.signed\.json$/, /(^|[\\/])twolocks-ledger\.json$/, /backup.*\.json$/i];
fs.rmSync(OUT, { recursive: true, force: true });
let files = 0;
for (const p of INCLUDE) {
  if (!fs.existsSync(p)) throw new Error("missing " + p);
  fs.cpSync(p, path.join(OUT, p), { recursive: true, filter: (s) => { const rel = path.relative(".", s); const ok = !SKIP.some((r) => r.test(rel)); if (ok && fs.statSync(s).isFile()) files++; return ok; } });
}
// no secrets, no owner data, no private paths
const bad = [];
// the local user name and home path are read at run time, so no personal name is written into this file
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BAD = [new RegExp(esc(os.userInfo().username), "i"), new RegExp(esc(os.homedir()).replace(/\\\\/g, "[\\\\/]"), "i"), /[A-Z]:\\Users\\/i, /[A-Z]:[\\/]Claude[\\/]/i,
  /[\w.+-]+@(gmail|yahoo|outlook|hotmail|proton)\.[a-z]+/i, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bsalt"\s*:\s*"[0-9a-f]{16,}/];
if (fs.existsSync(path.join(OUT, "ADMIN-PASSWORD.txt")) || fs.existsSync(path.join(OUT, "data"))) bad.push("secret file or data/ copied");
// an empty data/ (with .gitkeep) so forge's fs_permissions path exists in a fresh clone
fs.mkdirSync(path.join(OUT, "data")); fs.writeFileSync(path.join(OUT, "data", ".gitkeep"), "");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(OUT)) {
  if (/\.(webp|png|jpg|woff2|zip|tgz)$/.test(f)) continue;
  const t = fs.readFileSync(f, "utf8");
  const thirdParty = /licences[\\/]|OFL-/.test(f); // upstream licence texts list their authors' e-mail addresses
  for (const r of BAD) if (!(thirdParty && /@/.test(r.source)) && r.test(t)) bad.push(`${path.relative(OUT, f)}: ${r}`);
}
// the export's .gitignore must still cover secrets and data
const gi = fs.readFileSync(path.join(OUT, ".gitignore"), "utf8");
for (const need of ["ADMIN-PASSWORD.txt", "data/*", ".env", "node_modules/", "web/dl/", "build/"]) if (!gi.includes(need)) bad.push(".gitignore lacks " + need);
if (bad.length) { console.error("export blocked:\n" + bad.join("\n")); process.exit(1); }
console.log(`${OUT}: ${files} files, secret/private-path scan clean`);
if (process.argv.includes("--zip")) {
  const v = JSON.parse(fs.readFileSync("package.json", "utf8")).version, zip = path.resolve("web/dl", `twolocks-source-${v}.zip`);
  fs.mkdirSync("web/dl", { recursive: true });
  for (const f of fs.readdirSync("web/dl")) if (/^twolocks-source-.*\.zip$/.test(f)) fs.rmSync(path.join("web/dl", f));
  execFileSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", zip, "twolocks"], { cwd: "repo" });
  console.log(path.relative(".", zip), fs.statSync(zip).size, "bytes");
}
