// Builds the portable Windows practice app: build/win/Twolocks-practice/ -> web/dl/twolocks-practice-windows.zip.
// Bundles the server and launcher with esbuild, copies the built site, the Node.js runtime that runs this script
// (node.exe) and Foundry's anvil.exe, each with its licence. Zipped with Windows' own tar.exe (bsdtar).
import fs from "node:fs";
import path from "node:path";
import { execFileSync, execSync } from "node:child_process";
import { build } from "esbuild";

if (process.platform !== "win32") throw new Error("build the Windows zip on Windows");
const NAME = "Twolocks-practice", OUT = path.join("build", "win", NAME), APP = path.join(OUT, "app");
fs.rmSync(path.join("build", "win"), { recursive: true, force: true });
for (const d of ["runtime", "licences", "app/server", "app/data", "app/vectors"]) fs.mkdirSync(path.join(OUT, d), { recursive: true });
const common = { bundle: true, platform: "node", format: "esm", target: "node20", legalComments: "none", logLevel: "warning",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } };
await build({ ...common, entryPoints: ["server/server.mjs"], outfile: path.join(APP, "server", "server.mjs") });
await build({ ...common, entryPoints: ["win-src/launcher.mjs"], outfile: path.join(APP, "launcher.mjs") });
fs.writeFileSync(path.join(APP, "package.json"), JSON.stringify({ name: "twolocks-practice", private: true, type: "module" }) + "\n");
fs.cpSync("web", path.join(APP, "web"), { recursive: true, filter: (s) => !s.includes(path.join("web", "dl")) });
for (const f of ["proof.json", "gas.json"]) if (fs.existsSync(path.join("data", f))) fs.copyFileSync(path.join("data", f), path.join(APP, "data", f));
fs.copyFileSync("vectors/test-vectors.json", path.join(APP, "vectors", "test-vectors.json"));
fs.copyFileSync("brand.json", path.join(APP, "brand.json"));
fs.copyFileSync(process.execPath, path.join(OUT, "runtime", "node.exe"));
const anvil = execSync("where anvil", { encoding: "utf8" }).split(/\r?\n/)[0].trim();
fs.copyFileSync(anvil, path.join(OUT, "runtime", "anvil.exe"));
for (const f of fs.readdirSync("win-src/licences")) fs.copyFileSync(path.join("win-src/licences", f), path.join(OUT, "licences", f));
fs.writeFileSync(path.join(OUT, "licences", "VERSIONS.txt"), `node.exe ${process.version}\nanvil.exe ${execFileSync(anvil, ["--version"], { encoding: "utf8" }).split(/\r?\n/)[0]}\n`);
fs.copyFileSync("LICENSE", path.join(OUT, "LICENSE.txt"));
fs.copyFileSync("win-src/README.txt", path.join(OUT, "README.txt"));
fs.copyFileSync("win-src/Start Twolocks.cmd", path.join(OUT, "Start Twolocks.cmd"));
const zip = path.resolve("web/dl/twolocks-practice-windows.zip");
fs.mkdirSync("web/dl", { recursive: true });
fs.rmSync(zip, { force: true });
execFileSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", zip, NAME], { cwd: path.join("build", "win") });
console.log(zip.replace(process.cwd() + path.sep, ""), fs.statSync(zip).size, "bytes");
