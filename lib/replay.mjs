// The scripted run behind /proof: 5 kinds of refusal plus the passes around them, with fresh keys every run.
// The same code runs on a LOCAL FORK (scripts/refusals.mjs, through anvil) and on the practice chain inside a
// browser tab (/proof "Run it here"). `label` goes on every row so nobody mistakes either for the live chain.
import { createPublicClient, createWalletClient, parseEther } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { robinhood, walletAbi, readWallet, ETH_TOKEN } from "./chain.mjs";
import { fromHex } from "./bytes.mjs";
import { buildKeySetAsync, rawSign } from "./keys.mjs";
import { newSeed } from "./backup.mjs";
import { createLedger, memoryStorage, Refusal } from "./ledger.mjs";
import { digestOf } from "./digest.mjs";
import { createWallet, everydaySpend, sendBackup, refusalOf, backupArgs, encodeParams } from "./ops.mjs";

const hex32 = (n) => "0x" + BigInt(n).toString(16).padStart(64, "0");

export async function replay({ transport, factory, label, onRow = () => {}, onProgress = () => {}, pollingInterval = 50 }) {
  const chain = robinhood("http://127.0.0.1"), pc = createPublicClient({ chain, transport, pollingInterval });
  const fund = (a, eth) => pc.request({ method: "anvil_setBalance", params: [a, hex32(parseEther(eth))] });
  const mk = (pk) => createWalletClient({ account: privateKeyToAccount(pk), chain, transport, pollingInterval });
  const fresh = () => privateKeyToAccount(generatePrivateKey()).address;
  const everydayW = mk(generatePrivateKey()), relayW = mk(generatePrivateKey()), thiefAddr = fresh(), shop = fresh(), rescue = fresh();
  await fund(everydayW.account.address, "1"); await fund(relayW.account.address, "1");

  const seed = newSeed(), t0 = Date.now();
  const ks = await buildKeySetAsync(fromHex(seed), 4663, 0, (n, t) => onProgress(`Building the 256 one-time keys: ${n}/${t}`));
  const keyMs = Date.now() - t0;
  onProgress("Creating the wallet");
  const limits = [{ token: ETH_TOKEN.address, limit: parseEther("0.5") }];
  const { wallet, hash: createHash } = await createWallet({ pc, wc: relayW, factory, everyday: everydayW.account.address, keySet: ks, limits });
  await fund(wallet, "10");
  const ledger = createLedger(memoryStorage());
  ledger.register({ chainId: 4663, wallet, root: ks.root });
  const sign = async (action, p) => {
    const params = encodeParams(action, p), chainNext = Number(await pc.readContract({ address: wallet, abi: walletAbi, functionName: "nextIndex" }));
    return { params, signed: ledger.signOnce({ seed: fromHex(seed), chainId: 4663, wallet, root: ks.root, levels: ks.levels, chainNext, action, params }) };
  };
  const rows = [], add = (r) => { const row = { label, ...r }; rows.push(row); onRow(row); };
  const E = everydayW.account;
  onProgress("Running the calls");

  // 1. everyday key within limit
  let tx = await everydaySpend({ pc, wc: everydayW, wallet, token: ETH_TOKEN.address, to: shop, amount: parseEther("0.3") });
  add({ kind: "passes", title: "Everyday key sends 0.3 ETH (limit 0.5 a day)", result: tx.status, tx: tx.hash, block: tx.block, gasUsed: tx.gasUsed });
  // R1 over the limit
  let ref = await refusalOf({ pc, account: E, address: wallet, functionName: "spend", args: [ETH_TOKEN.address, shop, parseEther("0.3")] });
  add({ kind: "refused", id: "over-limit", title: "Everyday key tries 0.3 ETH more the same day", result: ref?.name, args: ref?.args });
  // R2 everyday key replacing the backup
  const junk = Array(67).fill("0x" + "11".repeat(32));
  ref = await refusalOf({ pc, account: E, address: wallet, functionName: "backup", args: [5, encodeParams("ReplaceBackup", { pubSeed: "0x" + "22".repeat(32), root: "0x" + "33".repeat(32) }), 0n, junk, Array(8).fill("0x" + "00".repeat(32))] });
  add({ kind: "refused", id: "everyday-replaces-backup", title: "Everyday key tries to replace the backup key", result: ref?.name });
  // 2. backup sends above the limit (key 0)
  let s = await sign("Send", { token: ETH_TOKEN.address, to: shop, amount: parseEther("4") });
  tx = await sendBackup({ pc, wc: relayW, wallet, action: "Send", params: s.params, signed: s.signed });
  add({ kind: "passes", title: "Backup key sends 4 ETH (above the limit), sent by a fresh gas wallet", result: tx.status, tx: tx.hash, block: tx.block, keyIndex: s.signed.index, gasUsed: tx.gasUsed });
  // R3 replayed backup signature
  ref = await refusalOf({ pc, account: relayW.account, address: wallet, functionName: "backup", args: backupArgs("Send", s.params, s.signed) });
  add({ kind: "refused", id: "replay", title: "The same backup signature sent again", result: ref?.name, args: ref?.args });
  // R4 reused one-time key: the client refuses, and the chain refuses a raw second signature
  const p2 = encodeParams("Send", { token: ETH_TOKEN.address, to: thiefAddr, amount: parseEther("5") });
  let clientRefusal = null;
  try { ledger.signOnce({ seed: fromHex(seed), chainId: 4663, wallet, root: ks.root, levels: ks.levels, chainNext: 1, action: "Send", params: p2, resendIndex: 0 }); }
  catch (e) { if (e instanceof Refusal) clientRefusal = e.code; else throw e; }
  const raw = rawSign(fromHex(seed), 4663, 0, 0, digestOf({ chainId: 4663, wallet, index: 0, root: ks.root, action: "Send", params: p2 }), ks.levels);
  ref = await refusalOf({ pc, account: relayW.account, address: wallet, functionName: "backup", args: backupArgs("Send", p2, { index: 0, ...raw }) });
  add({ kind: "refused", id: "reused-key", title: "A second message signed with used key 0 (client and chain)", result: ref?.name, client: clientRefusal ?? "none", args: ref?.args });
  // R5 another wallet / another chain
  const { wallet: walletB } = await createWallet({ pc, wc: relayW, factory, everyday: E.address, keySet: ks, limits, salt: hex32(1) });
  await fund(walletB, "10");
  const pB = encodeParams("Send", { token: ETH_TOKEN.address, to: thiefAddr, amount: parseEther("1") });
  const sigA = rawSign(fromHex(seed), 4663, 0, 0, digestOf({ chainId: 4663, wallet, index: 0, root: ks.root, action: "Send", params: pB }), ks.levels);
  ref = await refusalOf({ pc, account: relayW.account, address: walletB, functionName: "backup", args: backupArgs("Send", pB, { index: 0, ...sigA }) });
  add({ kind: "refused", id: "other-wallet", title: "A backup signature made for wallet A, sent to wallet B (same keys)", result: ref?.name });
  const sigC = rawSign(fromHex(seed), 4663, 0, 0, digestOf({ chainId: 1, wallet: walletB, index: 0, root: ks.root, action: "Send", params: pB }), ks.levels);
  ref = await refusalOf({ pc, account: relayW.account, address: walletB, functionName: "backup", args: backupArgs("Send", pB, { index: 0, ...sigC }) });
  add({ kind: "refused", id: "other-chain", title: "A backup signature made for chain id 1, sent on chain 4663", result: ref?.name });
  // 3. on-chain drill (key 1)
  s = await sign("Drill", {});
  tx = await sendBackup({ pc, wc: relayW, wallet, action: "Drill", params: s.params, signed: s.signed });
  add({ kind: "passes", title: "On-chain drill: records the date, moves nothing, uses key 1", result: tx.status, tx: tx.hash, block: tx.block, keyIndex: s.signed.index, gasUsed: tx.gasUsed });
  // 4. thief with the everyday key front-runs break glass (next day, fresh limit)
  await pc.request({ method: "evm_increaseTime", params: ["0x15180"] }); await pc.request({ method: "evm_mine", params: [] });
  s = await sign("BreakGlass", { to: rescue, tokens: [] });
  const before = await pc.getBalance({ address: wallet });
  const thiefTx = await everydaySpend({ pc, wc: everydayW, wallet, token: ETH_TOKEN.address, to: thiefAddr, amount: parseEther("0.5") });
  tx = await sendBackup({ pc, wc: relayW, wallet, action: "BreakGlass", params: s.params, signed: s.signed });
  const st = await readWallet(pc, wallet, [ETH_TOKEN]);
  add({ kind: "passes", title: "Thief with the everyday key gets in first, then break glass", result: tx.status, tx: tx.hash, thiefTx: thiefTx.hash, block: tx.block, keyIndex: s.signed.index, gasUsed: tx.gasUsed, walletBefore: before.toString(), thiefGot: (await pc.getBalance({ address: thiefAddr })).toString(), rescueGot: (await pc.getBalance({ address: rescue })).toString(), everydayAfter: st.everyday });
  ref = await refusalOf({ pc, account: E, address: wallet, functionName: "spend", args: [ETH_TOKEN.address, thiefAddr, 1n] });
  add({ kind: "refused", id: "after-break-glass", title: "Old everyday key after break glass", result: ref?.name });

  const bad = rows.filter((r) => (r.kind === "passes" ? r.result !== "success" : !r.result || r.result === "Error"));
  return { label, ran: new Date().toISOString(), factory, wallet, walletB, createTx: createHash, keySetMs: keyMs, rows, bad: bad.length };
}

