// The wallet on a PUBLIC network: deploys the factory, makes one wallet and runs sends, refusals, a drill and break
// glass as real transactions, refused calls included. Small amounts, fresh wallet keys, money returns to the gas account.
//   node scripts/public-run.mjs --net testnet --key FILE            the gas account's key file; made if missing
//   node scripts/public-run.mjs --net testnet --key FILE --go       sends the transactions, writes data/public-run.json
// Keep the key file outside the repo. --rpc and --out are for tests on a local chain.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, defineChain, encodeFunctionData, formatEther, http, MethodNotSupportedRpcError, parseEther } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ETH_TOKEN, factoryAbi, factoryBytecode, walletAbi } from "../lib/chain.mjs";
import { fromHex } from "../lib/bytes.mjs";
import { buildKeySetAsync } from "../lib/keys.mjs";
import { newSeed } from "../lib/backup.mjs";
import { createLedger, memoryStorage } from "../lib/ledger.mjs";
import { backupArgs, createWallet, encodeParams, everydaySpend, refusalOf, sendBackup } from "../lib/ops.mjs";

const NETS = {
  testnet: { id: 46630, name: "Robinhood Chain Testnet", rpc: "https://rpc.testnet.chain.robinhood.com", explorer: "https://explorer.testnet.chain.robinhood.com" },
  mainnet: { id: 4663, name: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", explorer: "https://robinhoodchain.blockscout.com" },
};
const LIMIT = "0.0005", SMALL = "0.0003", REST_OF_LIMIT = "0.0002", BIG = "0.001", DEPOSIT = "0.003", EVERYDAY_GAS = "0.0003", NEED = "0.004";
const REFUSED_GAS = 500_000n;
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : process.argv[i + 1]; };
const net = NETS[arg("net", "testnet")], keyFile = arg("key"), out = arg("out", "data/public-run.json"), rpc = arg("rpc", net?.rpc);
if (!net || !keyFile) { console.error("usage: node scripts/public-run.mjs --net testnet|mainnet --key FILE [--go]"); process.exit(2); }

function loadKey(file) {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ key: generatePrivateKey() }), { mode: 0o600, flag: "wx" });
  }
  return privateKeyToAccount(JSON.parse(fs.readFileSync(file, "utf8")).key);
}
const gasAccount = loadKey(keyFile);
const chain = defineChain({ id: net.id, name: net.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } }, fees: { estimateFeesPerGas: async ({ block }) => ({ maxFeePerGas: block.baseFeePerGas * 2n, maxPriorityFeePerGas: 0n }) } });
// a node that fills in transactions itself picks its own tip; switched off so the fees above always apply
const plain = http(rpc, { retryCount: 5, retryDelay: 800 });
const transport = (o) => { const t = plain(o); return { ...t, request: (r) => (r.method === "eth_fillTransaction" ? Promise.reject(new MethodNotSupportedRpcError(new Error("off"))) : t.request(r)) }; };
const pc = createPublicClient({ chain, transport, pollingInterval: 500 });
const client = (account) => createWalletClient({ account, chain, transport });
if ((await pc.getChainId()) !== net.id) throw new Error("the RPC answers for another chain");
const balance = await pc.getBalance({ address: gasAccount.address });
console.log(`${net.name}: gas account ${gasAccount.address} holds ${formatEther(balance)} ETH, needs ${NEED}`);
if (!process.argv.includes("--go")) process.exit(0);
if (balance < parseEther(NEED)) { console.error("not enough ETH, nothing sent"); process.exit(1); }

const gasW = client(gasAccount), everyday = privateKeyToAccount(generatePrivateKey()), everydayW = client(everyday);
const mined = async (hash) => { const r = await pc.waitForTransactionReceipt({ hash }); return { hash, status: r.status, block: Number(r.blockNumber), gasUsed: Number(r.gasUsed), contractAddress: r.contractAddress }; };
const pay = async (to, eth) => { const r = await mined(await gasW.sendTransaction({ to, value: parseEther(eth) })); if (r.status !== "success") throw new Error("funding failed"); };
const rows = [], add = (kind, title, tx, extra = {}) => { rows.push({ kind, title, result: tx.status, tx: tx.hash, block: tx.block, gasUsed: tx.gasUsed, ...extra }); console.log(kind.padEnd(7), title, "->", extra.error ?? tx.status); };
/** Reads the reason with a simulation, then really sends the call so the refusal is on the explorer. */
async function refused(title, w, functionName, args) {
  const why = await refusalOf({ pc, account: w.account, address: wallet, functionName, args });
  if (!why) throw new Error(`${title}: the wallet would have accepted this call, not sent`);
  const tx = await mined(await w.sendTransaction({ to: wallet, data: encodeFunctionData({ abi: walletAbi, functionName, args }), gas: REFUSED_GAS }));
  add("refused", title, tx, { error: why.name });
}

const dep = await mined(await gasW.deployContract({ abi: factoryAbi, bytecode: factoryBytecode }));
if (dep.status !== "success") throw new Error("factory deployment failed");
const factory = dep.contractAddress, seed = newSeed(), ks = await buildKeySetAsync(fromHex(seed), net.id, 0);
const made = await createWallet({ pc, wc: gasW, factory, everyday: everyday.address, keySet: ks, limits: [{ token: ETH_TOKEN.address, limit: parseEther(LIMIT) }] });
const wallet = made.wallet;
console.log("factory", factory, "wallet", wallet);
await pay(wallet, DEPOSIT); await pay(everyday.address, EVERYDAY_GAS);
const ledger = createLedger(memoryStorage());
ledger.register({ chainId: net.id, wallet, root: ks.root });
async function backup(action, p) {
  const params = encodeParams(action, p), chainNext = Number(await pc.readContract({ address: wallet, abi: walletAbi, functionName: "nextIndex" }));
  const signed = ledger.signOnce({ seed: fromHex(seed), chainId: net.id, wallet, root: ks.root, levels: ks.levels, chainNext, action, params });
  return { params, signed, tx: await sendBackup({ pc, wc: gasW, wallet, action, params, signed }) };
}
const eth = ETH_TOKEN.address, home = gasAccount.address;
add("passes", `Everyday key sends ${SMALL} ETH (limit ${LIMIT} a day)`, await everydaySpend({ pc, wc: everydayW, wallet, token: eth, to: home, amount: parseEther(SMALL) }));
await refused(`Everyday key tries ${SMALL} ETH more the same day`, everydayW, "spend", [eth, home, parseEther(SMALL)]);
const send = await backup("Send", { token: eth, to: home, amount: parseEther(BIG) });
add("passes", `Backup key sends ${BIG} ETH, above the limit`, send.tx, { keyIndex: send.signed.index });
await refused("The same backup signature sent again", gasW, "backup", backupArgs("Send", send.params, send.signed));
const drill = await backup("Drill", {});
add("passes", "On-chain drill: records the date, moves nothing", drill.tx, { keyIndex: drill.signed.index });
const before = await pc.getBalance({ address: wallet });
add("passes", `Thief with the everyday key takes the rest of the day's limit, ${REST_OF_LIMIT} ETH`, await everydaySpend({ pc, wc: everydayW, wallet, token: eth, to: everyday.address, amount: parseEther(REST_OF_LIMIT) }));
const glass = await backup("BreakGlass", { to: home, tokens: [] });
add("passes", "Break glass moves everything else out", glass.tx, { keyIndex: glass.signed.index, moved: formatEther(before - parseEther(REST_OF_LIMIT)) });
await refused("Old everyday key after break glass", everydayW, "spend", [eth, home, 1n]);

const left = await pc.getBalance({ address: wallet });
const bad = rows.filter((r) => (r.kind === "passes" ? r.result !== "success" : r.result !== "reverted" || r.error === "Error")).length + (left > 0n ? 1 : 0);
fs.writeFileSync(out, JSON.stringify({ network: net.name, chainId: net.id, explorer: net.explorer, ran: new Date().toISOString(), factory, factoryTx: dep.hash, factoryGas: dep.gasUsed, wallet, createTx: made.hash, rows }, null, 2));
console.log(bad ? `UNEXPECTED: ${bad}` : `all ${rows.length} rows as expected, wallet left with ${formatEther(left)} ETH`);
process.exit(bad ? 1 : 0);
