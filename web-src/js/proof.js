// /proof "Run it here": the same script as `npm run refusals` (lib/replay.mjs), on the practice chain in this tab.
// Each answer is set next to the recorded local-fork run, so a reader can see both give the same refusals.
import { createPublicClient, createWalletClient, custom, parseEther, toHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { $, api, esc, table } from "./common.js";
import { robinhood, factoryAbi, factoryBytecode } from "../../lib/chain.mjs";

const btn = $("#replay"), state = $("#replay-state"), out = $("#replay-out");
const eth = (w) => (Number(BigInt(w) / 10n ** 14n) / 1e4).toString();
btn?.addEventListener("click", async () => {
  btn.disabled = true; out.textContent = "";
  try {
    state.textContent = "Starting the practice chain in this tab…";
    const [{ createPracticeChain }, { replay }, recorded] = await Promise.all([import("../../lib/practice-chain.mjs"), import("../../lib/replay.mjs"), api("/api/proof").catch(() => null)]);
    const ch = await createPracticeChain(), transport = custom(ch.provider), chain = robinhood("http://127.0.0.1");
    const dev = privateKeyToAccount(generatePrivateKey()), pc = createPublicClient({ chain, transport, pollingInterval: 30 });
    await pc.request({ method: "anvil_setBalance", params: [dev.address, toHex(parseEther("10"))] });
    const r0 = await pc.waitForTransactionReceipt({ hash: await createWalletClient({ account: dev, chain, transport }).deployContract({ abi: factoryAbi, bytecode: factoryBytecode }) });
    const before = recorded?.rows ?? [];
    const rows = [];
    const draw = () => {
      out.innerHTML = table(["What was tried", "Answer in this tab", "Recorded run (local fork)"], rows.map((r, i) => {
        const rec = r.id ? before.find((x) => x.id === r.id) : before.filter((x) => x.kind === "passes")[rows.slice(0, i + 1).filter((x) => x.kind === "passes").length - 1];
        const st = r.kind === "refused" ? `<span class="stamp state-refused">refused</span>` : `<span class="stamp state-passes">went through</span>`;
        const same = rec ? (rec.result === r.result ? `<span class="same">same: <code>${esc(rec.result)}</code></span>` : `<span class="diff">different: <code>${esc(rec.result)}</code></span>`) : "-";
        const extra = r.thiefGot ? ` thief got ${eth(r.thiefGot)} ETH, rescue got ${eth(r.rescueGot)} ETH.` : r.gasUsed ? ` gas ${Number(r.gasUsed).toLocaleString("en-US")}` : "";
        return [esc(r.title), `${st}<code>${esc(r.result)}</code><span class="detail">${esc(extra)}</span>`, same];
      }), ["", "", (c) => (/diff/.test(c) ? "bad" : "")]);
    };
    const res = await replay({ transport, factory: r0.contractAddress, label: ch.label, pollingInterval: 30, onProgress: (t) => (state.textContent = t + "…"), onRow: (r) => { rows.push(r); draw(); } });
    const same = res.rows.filter((r) => r.kind === "refused").every((r) => before.find((x) => x.id === r.id)?.result === r.result);
    state.textContent = `Done: ${res.rows.length} rows, ${res.bad ? res.bad + " unexpected" : "all as expected"}${before.length ? `; refusals ${same ? "match" : "do NOT match"} the recorded run` : ""}. Keys built in ${(res.keySetMs / 1000).toFixed(1)} s. ${ch.label}`;
    out.dataset.done = same && !res.bad ? "match" : "mismatch";
  } catch (e) {
    state.textContent = `It stopped: ${e.shortMessage || e.message}. Nothing was sent anywhere.`;
  } finally { btn.disabled = false; }
});
