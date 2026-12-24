// Contract address and social links, set from /admin and rendered into every page. Saved in data/links.json.
// Saving needs the admin password (scrypt hash in data/admin.json, made by scripts/admin-password.mjs).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const ADDR = /^0x[0-9a-fA-F]{40}$/, EMPTY = Object.freeze({ ca: "", x: "", pons: "", chart: "", github: "", npm: "" });
const NPM = /^https:\/\/(?:www\.)?npmjs\.com\/package\/(?:@[\w.-]+\/)?[\w.-]+\/?$/;
const GITHUB = /^https:\/\/github\.com\/[\w.-]+(?:\/[\w.-]+)?\/?$/;
const MAX_FAILS = 5, WINDOW_MS = 15 * 60_000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (v) => v === "" || (/^https:\/\/[^\s"'<>]+$/.test(v) && v.length <= 300);

/** "@name", "name" or an x.com link becomes "name"; anything else is null. */
export function handleOf(v) {
  const m = String(v ?? "").trim().match(/^(?:https:\/\/(?:www\.)?(?:x|twitter)\.com\/|@)?([A-Za-z0-9_]{1,15})\/?$/);
  return m ? m[1] : null;
}
export function cleanLinks(b) {
  const s = (k) => String(b?.[k] ?? "").trim(), next = { ca: s("ca"), x: s("x"), pons: s("pons"), chart: s("chart"), github: s("github"), npm: s("npm") };
  if (next.ca && !ADDR.test(next.ca)) return { error: "The CA must be 0x and 40 characters." };
  if (next.x) { next.x = handleOf(next.x); if (!next.x) return { error: "The X handle has up to 15 letters, numbers or underscores." }; }
  if (!link(next.pons) || !link(next.chart)) return { error: "Links must start with https://" };
  if (next.github && !GITHUB.test(next.github)) return { error: "The GitHub link must look like https://github.com/name/repo." };
  if (next.npm && !NPM.test(next.npm)) return { error: "The npm link must look like https://www.npmjs.com/package/twolocks." };
  if (next.ca && !next.pons) next.pons = `https://ponsfamily.com/launchpad/${next.ca}`;
  return { links: next };
}
/** The CA as one line in the bar under the menu. Ticker and buy link appear only when brand.json says launched AND a CA is saved. */
export function strip(l, ticker, launched = false) {
  const line = (label, body, acts = "") => `<p class="engrave"><span class="k">${label}</span><span class="v">${body}</span>${acts ? `<span class="acts">${acts}</span>` : ""}</p>`;
  if (!launched) return line("Token", "Planned. Nothing to buy.");
  if (!l.ca) return line("Contract address", "posted here at launch");
  return line(`$${esc(ticker)} CA`, esc(l.ca), `<button type="button" data-copy="${esc(l.ca)}">Copy</button><a href="${esc(l.pons)}" rel="noopener">Buy on Pons</a>${l.chart ? `<a href="${esc(l.chart)}" rel="noopener">Chart</a>` : ""}`);
}
/** X, GitHub and npm links for the menu and the footer. Nothing is shown for a link that is not set. */
export function footLinks(l) {
  const item = (href, k, v, label) => `<a class="soc" href="${esc(href)}" rel="noopener" aria-label="${label}">${v}</a>`;
  return (l.x ? item(`https://x.com/${l.x}`, "X", "@" + esc(l.x), `Twolocks on X, @${esc(l.x)}`) : "") + (l.github ? item(l.github, "src", "GitHub", "Source code on GitHub") : "") + (l.npm ? item(l.npm, "pkg", "npm", "The twolocks package on npm") : "");
}
const ICON = {
  audit: '<path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5l-8-3Zm-1.2 14.2-3.9-3.9 1.5-1.5 2.4 2.4 5-5 1.5 1.5-6.5 6.5Z"/>',
  github: '<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.26-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.39.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z"/>',
  x: '<path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.2-8.3L1.7 3h6.4l4.4 5.9L17.8 3Zm-1.1 16.2h1.7L7.200 4.700H5.400l11.300 14.500Z"/>',
};
/** The first thing under the headline: our audit, the source, the X account. A link that is not set is left out. */
export function frontLinks(l) {
  const item = (href, icon, text) => `<li><a href="${esc(href)}"${href.startsWith("/") ? "" : ' rel="noopener"'}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg>${text}</a></li>`;
  return `<ul class="front" aria-label="Check the project">${item("/audit", "audit", "Audit")}${l.github ? item(l.github, "github", "GitHub") : ""}${l.x ? item(`https://x.com/${l.x}`, "x", "@" + esc(l.x)) : ""}</ul>`;
}
export function createLinks(dir, seed = {}) {
  const file = path.join(dir, "links.json"), auth = path.join(dir, "admin.json"), fails = new Map();
  let cache = null, cachedAt = -1;
  const changedAt = () => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const read = () => {
    const at = changedAt();
    if (cache && at === cachedAt) return cache;
    cachedAt = at;
    let saved = {};
    if (fs.existsSync(file)) try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error("[links] unreadable links.json, using brand.json:", e.message); }
    return (cache = cleanLinks({ ...EMPTY, ...seed, ...saved }).links ?? EMPTY);
  };
  const right = (pw) => {
    if (typeof pw !== "string" || !pw || pw.length > 200 || !fs.existsSync(auth)) return false;
    const { salt, hash } = JSON.parse(fs.readFileSync(auth, "utf8"));
    return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
  };
  function save(ip, b) {
    const now = Date.now(), f = fails.get(ip), n = f && now - f.t < WINDOW_MS ? f.n : 0;
    if (n >= MAX_FAILS) return [429, { error: "Too many wrong passwords. Wait 15 minutes." }];
    if (!right(b.password)) { fails.set(ip, { n: n + 1, t: now }); return [401, { error: "Wrong password." }]; }
    fails.delete(ip);
    const { links, error } = cleanLinks(b);
    if (error) return [422, { error }];
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(links, null, 2)); fs.renameSync(file + ".tmp", file);
    cache = links; cachedAt = changedAt();
    return [200, { links }];
  }
  return { read, save };
}
