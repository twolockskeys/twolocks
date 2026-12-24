// TWOLOCKS local server: plain pages, a small read API, the /admin links form and a proxy to the LOCAL FORK for /app.
// It holds no key and never sends a transaction to the live chain.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { isAddress, getAddress } from "viem";
import { publicClient, readWallet, CHAIN_ID, EXPLORER, STOCKS, ETH_TOKEN } from "../lib/chain.mjs";
import { THREATS, HASH_ONLY } from "../lib/threats.mjs";
import { CHECKS, ONCHAIN, CANNOT } from "../lib/drill.mjs";
import { createLinks, footLinks, frontLinks, strip } from "./links.mjs";
import * as R from "../lib/render.mjs";
import { refreshFork, STALE } from "../lib/forkutil.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +(process.env.PORT || 5730), HOST = process.env.HOST || "127.0.0.1";
const DATA = process.env.DATA_DIR || path.join(ROOT, "data"), WEB = path.join(ROOT, "web");
const brand = JSON.parse(fs.readFileSync(path.join(ROOT, "brand.json"), "utf8"));
const links = createLinks(DATA, { ca: brand.ca, x: brand.x, github: brand.github });
const live = publicClient(process.env.RPC_URL);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".zip": "application/zip", ".tgz": "application/gzip" };
const PAGES = { "/": "index.html", "/app": "app.html", "/proof": "proof.html", "/docs": "docs.html", "/download": "download.html", "/status": "status.html", "/audit": "audit.html", "/admin": "admin.html" };
const MOVED = { "/threats": "/proof#threats" };
const DL = path.join(WEB, "dl");
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
// the practice page may use these on the local fork only; anvil_setBalance is capped below
const FORK_METHODS = new Set(["eth_chainId", "eth_blockNumber", "eth_getBlockByNumber", "eth_call", "eth_estimateGas", "eth_gasPrice", "eth_maxPriorityFeePerGas", "eth_feeHistory", "eth_getBalance", "eth_getCode", "eth_getTransactionCount", "eth_sendRawTransaction", "eth_fillTransaction", "eth_getTransactionReceipt", "eth_getTransactionByHash", "eth_getLogs", "net_version", "anvil_setBalance", "evm_increaseTime", "evm_mine"]);
const MAX_BODY = 64_000, WINDOW_MS = 60_000, PER_IP = 600, MAX_IPS = 5000;
const hits = new Map();

// Behind nginx the peer is always 127.0.0.1: use the address nginx passes on, and trust it only from a local peer
function clientIp(req) {
  const peer = req.socket.remoteAddress || "?", local = /^(::1|127\.|::ffff:127\.)/.test(peer);
  return (local && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim()) || peer;
}
function limited(req) {
  const ip = clientIp(req), now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= PER_IP) return true;
  list.push(now); hits.set(ip, list);
  if (hits.size > MAX_IPS) for (const [k, v] of hits) if (now - v[v.length - 1] >= WINDOW_MS) hits.delete(k);
  return false;
}
const safe = (o) => JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v));
function send(req, res, status, body, type, cache = "no-store") {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { "content-type": type, "cache-control": cache, "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" };
  // no-transform: Cloudflare must not add its own script to our pages
  if (type.startsWith("text/html")) { h["content-security-policy"] = CSP; h["cache-control"] = `${cache}, no-transform`; }
  const br = buf.length > 1024 && /br/.test(req.headers["accept-encoding"] || "") && /text|json|javascript|svg/.test(type);
  if (br) { h["content-encoding"] = "br"; h.vary = "accept-encoding"; }
  res.writeHead(status, h);
  res.end(req.method === "HEAD" ? undefined : br ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : buf);
}
const json = (req, res, obj, status = 200) => send(req, res, status, safe(obj), "application/json");
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
async function body(req) {
  const parts = []; let n = 0;
  for await (const d of req) { n += d.length; if (n > MAX_BODY) throw Object.assign(new Error("Request too large."), { status: 413 }); parts.push(d); }
  try { return JSON.parse(Buffer.concat(parts).toString() || "{}"); } catch { throw Object.assign(new Error("The request is not JSON."), { status: 400 }); }
}
/** The local fork is "up" only if data/fork.json exists, is not stopped, and anvil answers. */
async function fork() {
  const f = readJson(path.join(DATA, "fork.json"));
  if (!f || f.stopped) return null;
  try {
    const r = await fetch(f.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return { ...f, head: parseInt(j.result, 16) };
  } catch { return null; }
}
async function forkRpc(b) {
  const f = await fork();
  if (!f) return [503, { error: "The local fork is not running. Start it with: npm run fork" }];
  const calls = Array.isArray(b) ? b : [b];
  for (const c of calls) {
    if (!FORK_METHODS.has(c?.method)) return [403, { error: `method not allowed on the practice proxy: ${c?.method}` }];
    if (c.method === "anvil_setBalance" && BigInt(c.params?.[1] ?? 0) > 100n * 10n ** 18n) return [403, { error: "practice funding is capped at 100 ETH" }];
  }
  const r = await fetch(f.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  const out = await r.json();
  if ([out].flat().some((x) => STALE.test(x?.error?.message ?? ""))) return [409, { error: "The local fork went stale: the public RPC keeps only recent state. Start a new practice session (step 1 re-forks at the latest block)." }];
  return [200, out];
}
let refreshing = null;
async function freshFork() {
  const f = await fork();
  if (!f) return [503, { error: "The local fork is not running. Start it with: npm run fork" }];
  refreshing ??= refreshFork(f).then((n) => { fs.writeFileSync(path.join(DATA, "fork.json"), JSON.stringify(n, null, 2)); return n; }).finally(() => (refreshing = null));
  const n = await refreshing;
  return [200, { label: n.label || "local fork", factory: n.factory, forkBlock: n.forkBlock, refreshed: n.refreshed }];
}

const GET = {
  async "/api/config"() {
    const f = await fork();
    return { name: brand.name, tagline: brand.tagline, chain: brand.chain, chainId: CHAIN_ID, launched: brand.launched === true, ticker: brand.launched ? brand.ticker : "", token: brand.launched ? "live" : "Planned", explorer: EXPLORER, tokens: [ETH_TOKEN, ...STOCKS], fork: f ? { label: f.label || "local fork", rpc: "/rpc/fork", factory: f.factory, forkBlock: f.forkBlock, head: f.head } : null };
  },
  async "/api/proof"() { return readJson(path.join(DATA, "proof.json")) ?? { rows: [], note: "No run yet. Run: npm run fork, then npm run refusals" }; },
  async "/api/gas"() { return { label: "local test EVM (forge), execution gas only", gas: readJson(path.join(DATA, "gas.json")) ?? {} }; },
  async "/api/threats"() { return { threats: THREATS, hashOnly: HASH_ONLY }; },
  async "/api/drill"() { return { checks: CHECKS, onchain: ONCHAIN, cannot: CANNOT }; },
  async "/api/vectors"() { return readJson(path.join(ROOT, "vectors", "test-vectors.json")); },
  async "/api/status"() {
    const f = await fork();
    let chain = null;
    try { const b = await live.getBlock(); chain = { chainId: CHAIN_ID, block: Number(b.number), time: Number(b.timestamp) }; } catch { chain = { error: "Robinhood Chain RPC did not answer" }; }
    return { server: "ok", chain, fork: f ? { label: "local fork", head: f.head, forkBlock: f.forkBlock, factory: f.factory, started: f.started } : null, proofRan: readJson(path.join(DATA, "proof.json"))?.ran ?? null };
  },
  async "/api/links"() { return links.read(); },
  async "/api/downloads"() { return { files: downloads() }; },
};
async function walletApi(url) {
  const a = url.searchParams.get("address"), net = url.searchParams.get("net") === "fork" ? "fork" : "live";
  if (!a || !isAddress(a, { strict: false })) return [422, { error: "Give a wallet address (0x + 40 hex)." }];
  let pc = live;
  if (net === "fork") { const f = await fork(); if (!f) return [503, { error: "The local fork is not running." }]; pc = publicClient(f.rpc); }
  const code = await pc.getCode({ address: getAddress(a) });
  if (!code || code === "0x") return [404, { error: "No contract at that address on " + (net === "fork" ? "the local fork" : "Robinhood Chain") + "." }];
  return [200, { net, label: net === "fork" ? "local fork" : "Robinhood Chain (read only)", ...(await readWallet(pc, a)) }];
}

/** Files offered on /download: size and SHA-256 computed from the file that is actually served (cached by mtime). */
const sums = new Map();
export function downloads() {
  if (!fs.existsSync(DL)) return [];
  return fs.readdirSync(DL).filter((f) => /\.(zip|tgz)$/.test(f)).map((f) => {
    const full = path.join(DL, f), st = fs.statSync(full), hit = sums.get(f);
    if (hit?.at !== st.mtimeMs) sums.set(f, { at: st.mtimeMs, sha256: crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex") });
    return { file: f, href: "/dl/" + f, bytes: st.size, sha256: sums.get(f).sha256, built: new Date(st.mtimeMs).toISOString() };
  });
}
const files = new Map();
const dataStamp = () => [...["proof.json", "gas.json", "public-run.json"].map((n) => path.join(DATA, n)), DL].map((n) => fs.statSync(n, { throwIfNoEntry: false })?.mtimeMs ?? 0).join(":");
function ssr(k, l) {
  const proof = () => readJson(path.join(DATA, "proof.json"));
  if (k === "nrefused") return R.nrefused(proof());
  if (k === "tabs") return R.tabs(proof(), readJson(path.join(DATA, "gas.json")));
  if (k === "cells") return R.cells(proof());
  if (k === "errs") return R.errs(proof());
  if (k === "dlart") return R.dlart(downloads());
  if (k === "checks") return R.checks();
  if (k === "drillrecord") return R.drillRecord(proof());
  if (k === "race") return R.race(proof());
  if (k === "refusals") return R.refusals(proof());
  if (k === "downloads") return R.downloads(downloads(), l);
  if (k === "npmcmd") return R.npmCmd(downloads(), l);
  if (k === "threats") return R.threats();
  if (k === "hash") return R.hashLists();
  if (k === "drill") return R.drill();
  if (k === "proof") return R.proof(readJson(path.join(DATA, "proof.json")));
  if (k === "publicrun") return R.publicRun(readJson(path.join(DATA, "public-run.json")));
  if (k === "gas") return R.gas(readJson(path.join(DATA, "gas.json")));
  return "";
}
function load(f) {
  const page = f.endsWith(".html"), l = links.read(), top = page ? strip(l, brand.ticker, brand.launched === true) : "", foot = page ? footLinks(l) : "", front = page ? frontLinks(l) : "";
  const at = fs.statSync(f).mtimeMs + top + foot + front + dataStamp(), hit = files.get(f);
  if (hit?.at === at) return hit;
  const raw = fs.readFileSync(f), buf = page ? Buffer.from(raw.toString().replaceAll("<!--LINKS-->", () => top).replaceAll("<!--SOCIAL-->", () => foot).replaceAll("<!--FRONT-->", () => front).replace(/<!--SSR:(\w+)-->/g, (_, k) => ssr(k, l))) : raw;
  files.set(f, { at, buf });
  return files.get(f);
}
function file(req, res, p) {
  const f = path.join(WEB, PAGES[p] ?? p);
  if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return false;
  if (p === "/admin") res.setHeader("x-robots-tag", "noindex, nofollow");
  const ext = path.extname(f);
  if (ext === ".zip" || ext === ".tgz") {
    res.writeHead(200, { "content-type": TYPES[ext], "content-length": fs.statSync(f).size, "content-disposition": `attachment; filename="${path.basename(f)}"`, "cache-control": "no-cache", "x-content-type-options": "nosniff" });
    if (req.method === "HEAD") res.end(); else fs.createReadStream(f).pipe(res);
    return true;
  }
  const cache = ext === ".html" || ext === ".js" || ext === ".css" ? "no-cache" : /\.(woff2|webp|jpg|png|svg)$/.test(ext) ? "public, max-age=604800" : "public, max-age=3600";
  send(req, res, 200, load(f).buf, TYPES[ext] || "application/octet-stream", cache);
  return true;
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x"), p = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
    if (p.startsWith("/api/") || p.startsWith("/rpc")) if (limited(req)) return json(req, res, { error: "Too many requests. Try again in a minute." }, 429);
    if (req.method === "POST") {
      if (p === "/rpc/fork") { const [s, o] = await forkRpc(await body(req)); return json(req, res, o, s); }
      if (p === "/api/fork/fresh") { const [s, o] = await freshFork(); return json(req, res, o, s); }
      if (p === "/api/links") { const [s, o] = links.save(clientIp(req), await body(req)); return json(req, res, o, s); }
      return json(req, res, { error: "not found" }, 404);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(req, res, { error: "method not allowed" }, 405);
    if (Object.hasOwn(GET, p)) return json(req, res, await GET[p](url));
    if (p === "/api/wallet") { const [s, o] = await walletApi(url); return json(req, res, o, s); }
    if (p === "/healthz") return json(req, res, { ok: true });
    if (Object.hasOwn(MOVED, p)) { res.writeHead(301, { location: MOVED[p] }); return res.end(); }
    if (p.startsWith("/api/")) return json(req, res, { error: "unknown endpoint" }, 404);
    if (file(req, res, p)) return;
    const nf = path.join(WEB, "404.html");
    return send(req, res, 404, fs.existsSync(nf) ? load(nf).buf : "not found", "text/html; charset=utf-8");
  } catch (e) {
    if (e.status) return json(req, res, { error: e.message }, e.status);
    if (e instanceof URIError) return json(req, res, { error: "bad path" }, 400);
    console.error("[error]", req.url, e.shortMessage || e.message);
    return json(req, res, { error: "The chain did not answer. Nothing was sent. Try again in a moment." }, 502);
  }
});
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) server.listen(PORT, HOST, () => console.log(`twolocks on http://${HOST}:${PORT}`));
