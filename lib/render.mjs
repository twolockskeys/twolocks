// Server-side HTML for the data parts of the pages (no layout shift, works without JS). Every number comes from
// data/proof.json (the scripted local-fork run), data/gas.json (forge) or the engine's own tables.
import { THREATS, HASH_ONLY } from "./threats.mjs";
import { CHECKS, ONCHAIN, CANNOT } from "./drill.mjs";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function table(heads, rows, cls = "stack") {
  return `<table class="${cls}"><thead><tr>${heads.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ""}>${r.map((c, i) => `<td data-h="${esc(heads[i])}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
const OUT = { lost: ["lost", "o-lost"], safe: ["safe", "o-safe"], limited: ["limited", "o-limited"], slow: ["slow", "o-slow"], "caught by drill": ["caught by drill", "o-caught"] };
export function threats() {
  return table(["What happened", "What you lose", "What you do", "Result"], THREATS.map((r) => {
    const [t, c] = OUT[r.outcome] ?? [r.outcome, ""];
    const row = [esc(r.case), esc(r.lose), esc(r.do), `<span class="pill ${c}">${esc(t)}</span>`];
    if (r.outcome === "lost") row.cls = "lost";
    return row;
  }), "threats-t");
}
export const hashLists = () => `<div><h3>Rests on hash functions only</h3><ul>${HASH_ONLY.rests.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div><div><h3>Does not</h3><ul>${HASH_ONLY.doesNot.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
export const checks = () => [...CHECKS, ONCHAIN].map((c) => `<li${c.usesKey ? ' class="uses"' : ""}><b>${esc(c.name)}${c.usesKey ? " (optional)" : ""}</b><i>${c.usesKey ? "uses 1 of 256 keys" : "uses no key"}</i><span>Finds ${esc(c.finds)}.</span></li>`).join("");
export const drill = () => table(["Check", "Finds", "Uses a key"], [...CHECKS, ONCHAIN].map((c) => [esc(c.name), esc(c.finds), c.usesKey ? "yes, 1 of 256" : "no"])) + `<p>No drill can show:</p><ul>${CANNOT.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`;
const short = (h) => (h ? `<code>${esc(h.slice(0, 10))}…${esc(h.slice(-6))}</code>` : "");
export const eth = (wei) => (Number(BigInt(wei) / 10n ** 14n) / 1e4).toString();
const when = (iso) => (iso ? `${esc(iso.slice(0, 10))} ${esc(iso.slice(11, 16))} UTC` : "");
const NO_RUN = `<p>No run yet. Run <code>npm run fork</code>, then <code>npm run refusals</code>.</p>`;

/** Drill row in the home drill scene: what the last scripted on-chain drill did. */
export function drillRecord(p) {
  const r = p?.rows?.find((x) => /drill/i.test(x.title) && x.kind === "passes");
  const local = `<dt>Local drill</dt><dd>0 keys used</dd><dt>Moved by a local drill</dt><dd class="same">nothing</dd>`;
  if (!r) return `<dl>${local}</dl>`;
  return `<dl>${local}<dt>On-chain drill, key used</dt><dd>key ${esc(r.keyIndex)} of 256</dd><dt>Moved by it</dt><dd class="same">nothing</dd><dt>Gas (execution)</dt><dd>${Number(r.gasUsed).toLocaleString("en-US")}</dd></dl><p class="mono-s note">local fork run, ${when(p.ran)}</p>`;
}

/** The front-run race: thief transfers first, break glass second. Bars are shares of the wallet before the race. */
export function race(p) {
  const r = p?.rows?.find((x) => x.thiefGot);
  if (!r) return NO_RUN;
  const before = BigInt(r.walletBefore), thief = BigInt(r.thiefGot), rescue = BigInt(r.rescueGot), pct = (v) => Math.max(1.5, Number((v * 10000n) / before) / 100);
  const lane = (cls, who, sub, v, label) => `<div class="lane ${cls}"><div class="who">${who}<small>${sub}</small></div><div class="barbox"><svg class="bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width="${pct(v)}" height="10"/></svg><span class="amt">${label}</span></div></div>`;
  return `<div class="lanes">${lane("thief", "1. Thief, everyday key", "transfers land first", thief, `${eth(thief)} ETH = today's limit`)}${lane("rescue", "2. You, backup key", `break glass, key ${esc(r.keyIndex)}`, rescue, `${eth(rescue)} ETH to the new address`)}</div>
<div class="axis"><span></span><div><span>0</span><span>wallet before: ${eth(before)} ETH</span></div></div>
<p class="src note">Local fork run ${when(p.ran)}, fork of ${esc(p.forkOf)}. Daily limit 0.5 ETH. After the rescue the old everyday key is refused: <code>NotEveryday</code>. The same race is a Foundry test: <code>test_thiefFrontRunsBreakGlass_takesAtMostTheDailyLimit</code>.</p>`;
}

function rowsOf(p, filter = () => true) {
  return p.rows.filter(filter).map((r) => {
    const detail = [r.tx && `tx ${short(r.tx)}`, r.keyIndex !== undefined && `backup key ${esc(r.keyIndex)}`, r.client && `this device refused too: ${esc(r.client)}`, r.thiefGot && `thief got ${eth(r.thiefGot)} ETH, rescue got ${eth(r.rescueGot)} ETH`, r.gasUsed && `gas ${Number(r.gasUsed).toLocaleString("en-US")}`].filter(Boolean).join("; ");
    const st = r.kind === "refused" ? `<span class="stamp state-refused">refused</span>` : `<span class="stamp state-passes">went through</span>`;
    return [esc(r.title), `${st}<code>${esc(r.result)}</code>`, `<span class="detail">${detail || "-"}</span>`];
  });
}
/** Home: the refused rows only. */
export function refusals(p) {
  if (!p?.rows?.length) return NO_RUN;
  return table(["What was tried", "Answer", "Detail"], rowsOf(p, (r) => r.kind === "refused"), "ledger") + `<p class="note mono-s">local fork run ${when(p.ran)}; wallet ${short(p.wallet)}; 256 backup keys built in ${esc(p.keySetMs)} ms</p>`;
}
/** /proof: every row in order. */
export function proof(p) {
  if (!p?.rows?.length) return NO_RUN;
  const meta = `<p class="note">Last run ${when(p.ran)} on a ${esc(p.label)} of ${esc(p.forkOf)}, forked at block ${esc(p.forkBlock)}. Wallet ${short(p.wallet)}. Building the 256 backup keys took ${esc(p.keySetMs)} ms.</p>`;
  return meta + table(["What was tried", "Answer", "Detail"], rowsOf(p), "ledger");
}
/** /proof: the run on a public network (scripts/public-run.mjs), every row a real transaction. Nothing until it has run. */
export function publicRun(p) {
  if (!p?.rows?.length) return "";
  const link = (kind, id) => `<a href="${esc(p.explorer)}/${kind}/${esc(id)}" rel="noopener" target="_blank">${short(id)}</a>`;
  const rows = p.rows.map((r) => [esc(r.title), r.kind === "refused" ? `refused <code>${esc(r.error)}</code>` : "went through", `tx ${link("tx", r.tx)}; gas ${Number(r.gasUsed).toLocaleString("en-US")}`]);
  return `<h2>The run on ${esc(p.network)}.</h2><p class="note">Run ${when(p.ran)}, chain id ${esc(p.chainId)}, small amounts and fresh keys. Refused calls were sent too, so you can open them on the explorer. Factory ${link("address", p.factory)}, wallet ${link("address", p.wallet)}.</p>` + table(["What was tried", "Answer", "Transaction"], rows, "ledger");
}
export function gas(g) {
  const rows = Object.entries(g ?? {});
  if (!rows.length) return "<p>No gas table yet (run the Foundry tests).</p>";
  return `<p class="note">Local test EVM (forge), execution gas only. A real transaction adds 21,000 base gas plus calldata (about 2.4 KB for a backup call).</p>` + table(["Call", "Gas"], rows.map(([k, v]) => [esc(k), `<code>${Number(v).toLocaleString("en-US")}</code>`]));
}

const KB = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const KINDS = [
  { re: /^twolocks-\d.*\.tgz$/, ico: "npm", title: "CLI package (.tgz)", body: "The <code>twolocks</code> command: status, drill, verify, new, restore. Node.js 20 or newer. Not on the npm registry yet, so install it from this file." },
  { re: /windows.*\.zip$/i, ico: "Win", title: "Windows practice app (.zip)", body: "Unzip, double-click <code>Start Twolocks.cmd</code>. It starts a local fork and the practice app in your browser, with nothing to install. Includes the Node.js runtime and Foundry's anvil, each with its licence." },
  { re: /source.*\.zip$/i, ico: "{ }", title: "Source code (.zip)", body: "Contracts, engine, CLI, server, tests. The same tree as the repo, MIT licence. Our own audit, no outside one." },
];
export function downloads(list) {
  if (!list?.length) return `<p class="callbox">This copy has no download files. In the source tree, build them with <code>npm run dist</code>.</p>`;
  const item = (d) => {
    const k = KINDS.find((x) => x.re.test(d.file)) ?? { ico: "file", title: d.file, body: "" };
    return `<div class="dl-item"><div class="ico" aria-hidden="true">${k.ico}</div><div><h2>${k.title}</h2><p>${k.body}</p><dl><dt>File</dt><dd>${esc(d.file)}</dd><dt>Size</dt><dd>${KB(d.bytes)} (${d.bytes.toLocaleString("en-US")} bytes)</dd><dt>SHA-256</dt><dd>${esc(d.sha256)}</dd><dt>Built</dt><dd>${when(d.built)}</dd></dl></div><a class="btn btn-line go" href="${esc(d.href)}" download>Download</a></div>`;
  };
  const order = (d) => KINDS.findIndex((x) => x.re.test(d.file));
  return `<div class="dl-list">${[...list].sort((a, b) => order(a) - order(b)).map(item).join("")}</div>`;
}
/** Until the package is on npm (admin saves the npm link), only the .tgz install is shown. */
export function npmCmd(list, l) {
  if (l?.npm) return "npm install -g twolocks";
  const t = list?.find((d) => /^twolocks-\d.*\.tgz$/.test(d.file));
  return `npm install -g ./${esc(t?.file ?? "twolocks-0.1.0.tgz")}`;
}

// ---- home, redesigned 24 Dec 2026 ----
const refusedRows = (p) => (p?.rows ?? []).filter((r) => r.kind === "refused");
export const nrefused = (p) => String(refusedRows(p).length || "-");
const ICON = {
  send: '<path d="M4 12h15M13 6l6 6-6 6"/>', down: '<path d="M12 4v15M6 13l6 6 6-6"/>', up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
  swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>', drill: '<path d="M5 12.5l4.5 4.5L19 7"/>', glass: '<path d="M12 3v7l-4 3 6 3-2 5"/><circle cx="12" cy="12" r="9.5"/>', no: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const card = (ico, title, sub, val, unit = "", cls = "") => `<li class="kcard ${cls}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[ico]}</svg><span><b>${esc(title)}</b><small>${esc(sub)}</small></span><i>${esc(val)}${unit ? `<small>${esc(unit)}</small>` : ""}</i></li>`;
/** Home tabs. Gas is from data/gas.json (forge), refusals from data/proof.json, checks from the engine. */
export function tabs(p, g) {
  const gas = (k) => (g?.[k] ? Number(g[k]).toLocaleString("en-US") : "-");
  const SHORT = { "over-limit": "More than today's limit", "everyday-replaces-backup": "Everyday key replaces the backup", replay: "Same signature sent again", "reused-key": "Second message, used key", "other-wallet": "Signature for another wallet", "other-chain": "Signature for another chain", "after-break-glass": "Old key after break glass" };
  const sets = [
    ["everyday", "Everyday key", [card("send", "Send within the limit", "first payment of the day", gas("everyday spend ERC-20 (first today)"), "gas"), card("send", "Send again today", "counted against the same limit", gas("everyday spend ERC-20 (again today)"), "gas"), card("down", "Lower a limit", "takes effect at once", gas("everyday lower limit"), "gas")]],
    ["backup", "Backup key", [card("send", "Send above the limit", "any token, one signature", gas("backup send ERC-20"), "gas"), card("up", "Raise a limit", "only the backup can", gas("backup raise limit"), "gas"), card("swap", "Replace the everyday key", "the old one is refused after", gas("backup replace everyday key"), "gas"), card("swap", "Replace the backup itself", "a new set of 256 keys", "1", "key"), card("drill", "On-chain drill", "records the date, moves nothing", gas("backup drill (on-chain)"), "gas"), card("glass", "Break glass", "ETH and 2 tokens moved out", gas("break glass (ETH + 2 tokens)"), "gas")]],
    ["refused", "Refused", refusedRows(p).map((r) => card("no", SHORT[r.id] ?? r.title, r.client ? "this device refused it too" : "local fork run", r.result, "", "bad"))],
    ["drill", "Drill checks", [...CHECKS, ONCHAIN].map((c) => card("drill", c.name, c.usesKey ? "optional" : "rebuilt on your device", c.usesKey ? "1" : "0", c.usesKey ? "key" : "keys"))],
  ];
  return `<div class="tabs" data-tabs><div role="tablist" aria-label="Rights and checks">${sets.map(([id, t, c], i) => `<button type="button" role="tab" id="t-${id}" aria-controls="p-${id}" aria-selected="${i === 1}"${i === 1 ? "" : ' tabindex="-1"'}>${t} <span>${c.length}</span></button>`).join("")}</div>${sets.map(([id, , c], i) => `<ul role="tabpanel" id="p-${id}" aria-labelledby="t-${id}"${i === 1 ? "" : " hidden"}>${c.join("")}</ul>`).join("")}<p class="src">Gas is execution gas measured by forge. Refusals: local fork of Robinhood Chain, ${when(p?.ran)}.</p></div>`;
}
/** The race as cells: one cell is 0.1 ETH of the wallet before the race. */
export function cells(p) {
  const r = p?.rows?.find((x) => x.thiefGot);
  if (!r) return NO_RUN;
  const n = (wei) => Number(BigInt(wei) / 10n ** 17n), all = n(r.walletBefore), th = n(r.thiefGot), re = n(r.rescueGot);
  const row = (name, wei, a, b, cls) => `<div class="cellrow ${cls}"><p><span>${name}</span><b>${eth(wei)} ETH</b></p><div class="cells">${Array.from({ length: all }, (_, i) => `<i${i >= a && i < b ? ' class="on"' : ""}></i>`).join("")}</div></div>`;
  return `<div class="p-head"><span>Break glass, recorded run</span><small>1 cell = 0.1 ETH</small></div>${row("In the wallet before", r.walletBefore, 0, all, "w")}${row("Thief, everyday key", r.thiefGot, 0, th, "t")}${row(`You, backup key ${esc(r.keyIndex)}`, r.rescueGot, th, th + re, "y")}<div class="p-foot"><span>Old everyday key afterwards</span><b class="no">NotEveryday</b></div>`;
}
export const errs = (p) => `<ul>${refusedRows(p).map((r) => `<li><span>${esc(r.id)}</span><b>${esc(r.result)}</b></li>`).join("")}</ul>`;
export const dlart = (list) => `<ul>${(list ?? []).map((d) => `<li><span>${esc(d.file)}</span><b>${KB(d.bytes)}</b></li>`).join("") || "<li><span>npm run dist</span></li>"}</ul>`;
