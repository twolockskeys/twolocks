// Link preview and touch icon from the real page. node scripts/og.mjs (server on 5731)
import { chromium } from "playwright-core"; import fs from "node:fs";
const b = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, bypassCSP: true }); await p.goto((process.env.BASE || "http://127.0.0.1:5731") + "/");
await p.addStyleTag({ content: ".bar,.top nav,.top>.btn,.stats,.field-cap,.hero .row{display:none!important}.top{background:none!important;border:0!important;backdrop-filter:none!important}.hero{min-height:570px!important}" });
await p.waitForTimeout(2500); await p.screenshot({ path: "web/img/og.jpg", type: "jpeg", quality: 88 });
for (const s of [180, 512]) { const q = await b.newPage({ viewport: { width: s, height: s } }); await q.setContent(`<style>body{margin:0;background:#0A0909}svg{display:block;width:100vw;height:100vh}</style>` + fs.readFileSync("web/favicon.svg", "utf8")); await q.screenshot({ path: `web/img/icon-${s}.png` }); }
await b.close();
