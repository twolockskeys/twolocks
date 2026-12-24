// Screens of the redesign. node scripts/look.mjs [glass] [paths...]
import { chromium } from "playwright-core"; import fs from "node:fs";
const args = process.argv.slice(2), base = process.env.BASE || "http://127.0.0.1:5731";
const b = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
if (args[0] === "glass") {
  args.shift(); const p = await b.newPage({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" }); await p.goto(base + "/status");
  const d = await p.evaluate(async () => { const m = await import("/js/glass.js"); const x = document.createElement("div"); x.style.cssText = "width:380px;height:380px"; document.body.append(x); m.mount(x, document.body); return x.querySelector("canvas").toDataURL("image/webp", 0.9); });
  fs.writeFileSync("web/img/glass.webp", Buffer.from(d.split(",")[1], "base64")); console.log("glass", fs.statSync("web/img/glass.webp").size);
}
const shot = async (path, name, w, h) => {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900 }), p = await c.newPage(), errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text())); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + path); await p.waitForTimeout(2200); await p.screenshot({ path: `shots/${name}-top.png` });
  const of = await p.evaluate(() => { const W = document.documentElement.clientWidth; return { sw: document.documentElement.scrollWidth, W, out: [...document.querySelectorAll("main *,footer *,header *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 1 && !e.closest("[role=tablist],svg,canvas,.art,pre"); }).slice(0, 5).map((e) => e.className || e.tagName) }; });
  await p.screenshot({ path: `shots/${name}.png`, fullPage: true }); console.log(name, JSON.stringify(of), errs.slice(0, 3)); await c.close();
};
const list = args.length ? args : ["/"];
await Promise.all(list.flatMap((x) => { const n = x === "/" ? "home" : x.slice(1); return [shot(x, n, 1440, 900), shot(x, n + "-m", 390, 844)]; }));
await b.close();
