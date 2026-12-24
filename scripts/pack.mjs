// Builds the twolocks npm package into build/pkg (bundled CLI + engine, types, README, LICENSE, test vectors),
// runs `npm pack` and copies the .tgz to web/dl/. It never runs `npm publish` or `npm login`: the owner does that.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { build } from "esbuild";

const root = JSON.parse(fs.readFileSync("package.json", "utf8"));
const OUT = "build/pkg";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT + "/dist", { recursive: true });
fs.mkdirSync(OUT + "/vectors", { recursive: true });
const common = { bundle: true, platform: "node", format: "esm", target: "node20", legalComments: "none", logLevel: "warning", define: { __TWOLOCKS_VERSION__: JSON.stringify(root.version) },
  // bundled CommonJS bits may call require(): give ESM a real one
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } };
await build({ ...common, entryPoints: ["cli/twolocks.mjs"], outfile: OUT + "/dist/cli.mjs" });
await build({ ...common, entryPoints: ["pkg-src/index.mjs"], outfile: OUT + "/dist/index.mjs" });
fs.copyFileSync("pkg-src/index.d.ts", OUT + "/index.d.ts");
fs.copyFileSync("pkg-src/README.md", OUT + "/README.md");
fs.copyFileSync("LICENSE", OUT + "/LICENSE");
fs.copyFileSync("vectors/test-vectors.json", OUT + "/vectors/test-vectors.json");
const pkg = {
  name: "twolocks",
  version: root.version,
  description: "Everyday key + hash-based backup key wallet tools for Robinhood Chain: status, drill, verify. Not audited.",
  type: "module",
  bin: { twolocks: "dist/cli.mjs" },
  main: "dist/index.mjs",
  types: "index.d.ts",
  exports: { ".": { types: "./index.d.ts", default: "./dist/index.mjs" }, "./package.json": "./package.json" },
  files: ["dist", "vectors", "index.d.ts", "README.md", "LICENSE"],
  engines: { node: ">=20" },
  keywords: ["wallet", "wots", "hash-based-signatures", "backup", "robinhood-chain", "cli"],
  license: "MIT",
};
fs.writeFileSync(OUT + "/package.json", JSON.stringify(pkg, null, 2) + "\n");
// the CLI must start with a shebang so npm's bin shim works on every OS
const cli = fs.readFileSync(OUT + "/dist/cli.mjs", "utf8");
if (!cli.startsWith("#!/usr/bin/env node")) fs.writeFileSync(OUT + "/dist/cli.mjs", "#!/usr/bin/env node\n" + cli.replace(/^#!.*\n/m, ""));
const tgz = execSync("npm pack --silent", { cwd: OUT, encoding: "utf8" }).trim().split("\n").pop();
fs.mkdirSync("web/dl", { recursive: true });
for (const f of fs.readdirSync("web/dl")) if (/^twolocks-\d.*\.tgz$/.test(f)) fs.rmSync(path.join("web/dl", f));
fs.renameSync(path.join(OUT, tgz), path.join("web/dl", tgz));
console.log(`web/dl/${tgz}`, fs.statSync(path.join("web/dl", tgz)).size, "bytes");
