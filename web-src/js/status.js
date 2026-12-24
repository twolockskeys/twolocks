import { $, api, esc } from "./common.js";
const cell = (label, ok, big, small) => `<div><b>${label}</b><span><i class="dot ${ok === null ? "" : ok ? "ok" : "no"}"></i>${big}</span>${small ? `<small>${small}</small>` : ""}</div>`;
api("/api/status").then((s) => {
  const c = s.chain, f = s.fork;
  $("#st").innerHTML = cell("Server", true, "Up", "this page came from it")
    + cell("Robinhood Chain", !!c?.block, c?.block ? `Block ${c.block.toLocaleString("en-US")}` : "No answer", c?.block ? `${new Date(c.time * 1000).toISOString().slice(0, 19).replace("T", " ")} UTC, chain id ${c.chainId}, read through a public RPC` : esc(c?.error))
    + cell("Local fork", !!f, f ? `Running, block ${f.head.toLocaleString("en-US")}` : "Not running", f ? `factory ${esc(f.factory)}` : "start it with npm run fork")
    + cell("Last scripted run", s.proofRan ? true : null, s.proofRan ? `${esc(s.proofRan.slice(0, 10))}` : "None yet", s.proofRan ? `${esc(s.proofRan.slice(11, 16))} UTC on a local fork, see Proof` : "npm run refusals");
}).catch((e) => ($("#st").innerHTML = cell("Server", false, "No answer", esc(e.message))));
$("#wf").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#wout").textContent = "Reading…";
  try {
    const w = await api(`/api/wallet?address=${encodeURIComponent($("#wa").value.trim())}&net=${$("#wn").value}`);
    const d = w.lastDrill ? Math.floor((w.time - w.lastDrill) / 86400) : null;
    $("#wout").innerHTML = `<p class="pill">${esc(w.label)}</p><dl class="wallet-dl"><dt>Everyday key</dt><dd>${esc(w.everyday)}</dd><dt>Backup keys left</dt><dd>${w.keysLeft} of 256</dd><dt>Last drill</dt><dd>${d === null ? "never on chain" : `${d} days ago`}</dd></dl><table class="stack"><thead><tr><th>Token</th><th>Balance</th><th>Daily limit</th><th>Left today</th></tr></thead><tbody>${w.tokens.map((t) => `<tr><td data-h="Token">${esc(t.symbol)}</td><td data-h="Balance">${esc(t.fmt.balance ?? "?")}</td><td data-h="Daily limit">${esc(t.fmt.limit)}</td><td data-h="Left today">${esc(t.fmt.leftToday)}</td></tr>`).join("")}</tbody></table>`;
  } catch (err) { $("#wout").textContent = err.message; }
});
