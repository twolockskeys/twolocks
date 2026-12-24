// Builds web/: wraps each web-src/pages/*.html in the shell, bundles web-src/js/*.js with esbuild.
// Page meta lines at the top of each page: <!--title: --> <!--desc: --> <!--path: --> <!--body: --> <!--head: --> <!--script: -->
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
const shell = fs.readFileSync("web-src/shell.html", "utf8");
const mark = fs.readFileSync("web/img/mark.svg", "utf8").trim().replace(/ width="100" height="100"/, "").replace("<svg ", '<svg aria-hidden="true" focusable="false" ');
for (const f of fs.readdirSync("web-src/pages")) {
  const src = fs.readFileSync(path.join("web-src/pages", f), "utf8");
  const meta = (k) => src.match(new RegExp(`<!--${k}: (.*?)-->`))?.[1] ?? "";
  const body = src.replace(/<!--(title|desc|script|path|body|head): .*?-->\n?/g, "").trim();
  const script = (meta("script") ? `<script type="module" src="${meta("script")}"></script>\n` : "") + `<script type="module" src="/js/site.js"></script>`;
  let html = shell.replace(/\{\{title\}\}/g, meta("title")).replace(/\{\{desc\}\}/g, meta("desc")).replace("{{body}}", meta("body")).replace("{{head}}", meta("head") ? meta("head") + "\n" : "")
    .replaceAll("{{mark}}", () => mark).replace("{{main}}", () => body).replace("{{script}}", () => script);
  const p = meta("path");
  if (p) html = html.replace(`data-p="${p}"`, `data-p="${p}" aria-current="page"`);
  fs.writeFileSync(path.join("web", f), html);
}
fs.rmSync("web/js", { recursive: true, force: true });
const entries = fs.readdirSync("web-src/js").filter((f) => f.endsWith(".js") && f !== "common.js").map((f) => path.join("web-src/js", f));
await build({ entryPoints: entries, bundle: true, format: "esm", minify: true, outdir: "web/js", target: "es2022", logLevel: "warning", legalComments: "none", splitting: true, chunkNames: "chunk-[hash]" });
await build({ entryPoints: ["web-src/boot.js"], minify: true, outfile: "web/js/boot.js", logLevel: "warning" });
for (const f of fs.readdirSync("web/js")) console.log("web/js/" + f, fs.statSync("web/js/" + f).size);
