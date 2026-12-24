// Robinhood Chain access (read-only here) with RPC fallbacks, and wallet reads.
import { createPublicClient, http, fallback, defineChain, getAddress, parseAbi, formatUnits } from "viem";
import artifacts from "./artifacts.json" with { type: "json" };

export const CHAIN_ID = 4663;
export const RPCS = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com"];
export const EXPLORER = "https://robin.etherscan.io";
export const { walletAbi, factoryAbi, factoryBytecode } = artifacts;
export const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)", "function symbol() view returns (string)", "function decimals() view returns (uint8)"]);
// Stock-token contracts on Robinhood Chain (symbols read on chain 2026-12-23).
export const STOCKS = Object.freeze([
  { symbol: "NVDA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC", decimals: 18 },
  { symbol: "TSLA", address: "0x322F0929c4625eD5bAd873c95208D54E1c003b2d", decimals: 18 },
  { symbol: "GOOGL", address: "0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3", decimals: 18 },
  { symbol: "SPY", address: "0x117cc2133c37B721F49dE2A7a74833232B3B4C0C", decimals: 18 },
  { symbol: "QQQ", address: "0xD5f3879160bc7c32ebb4dC785F8a4F505888de68", decimals: 18 },
]);
export const ETH_TOKEN = { symbol: "ETH", address: "0x0000000000000000000000000000000000000000", decimals: 18 };

export const robinhood = (rpc) => defineChain({ id: CHAIN_ID, name: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: rpc ? [rpc] : RPCS } } });
const UA = { fetchOptions: { headers: { "user-agent": "twolocks-client/0.1" } } };
export function publicClient(rpc) {
  const transport = rpc ? http(rpc, UA) : fallback(RPCS.map((u) => http(u, { ...UA, timeout: 10_000 })));
  return createPublicClient({ chain: robinhood(rpc), transport });
}

/** Everything a status/drill needs from one wallet. */
export async function readWallet(client, wallet, tokens = [ETH_TOKEN, ...STOCKS]) {
  const address = getAddress(wallet);
  const c = { address, abi: walletAbi };
  const [st, today, chainId, block] = await Promise.all([
    client.readContract({ ...c, functionName: "state" }),
    client.readContract({ ...c, functionName: "today" }),
    client.getChainId(),
    client.getBlock(),
  ]);
  const rows = await Promise.all(tokens.map(async (t) => {
    const [limit, left, bal] = await Promise.all([
      client.readContract({ ...c, functionName: "limit", args: [t.address] }),
      client.readContract({ ...c, functionName: "remainingToday", args: [t.address] }),
      t.address === ETH_TOKEN.address ? client.getBalance({ address }) : client.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }).catch(() => null),
    ]);
    return { ...t, limit, leftToday: left, balance: bal, fmt: { limit: formatUnits(limit, t.decimals), leftToday: formatUnits(left, t.decimals), balance: bal == null ? null : formatUnits(bal, t.decimals) } };
  }));
  const [everyday, pubSeed, root, nextIndex, lastDrill, createdAt] = st;
  return { chainId, block: Number(block.number), time: Number(block.timestamp), wallet: address, everyday, pubSeed, root, nextIndex: Number(nextIndex), lastDrill: Number(lastDrill), createdAt: Number(createdAt), today: Number(today), keysLeft: 256 - Number(nextIndex), tokens: rows };
}
