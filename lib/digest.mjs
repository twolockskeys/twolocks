// The message a one-time key signs. Mirrors TwoLocks.digestOf:
//   keccak256(abi.encode(DOMAIN, chainId, wallet, uint64 index, bytes32 root, uint8 action, keccak256(params)))
import { encodeAbiParameters, keccak256, toHex as vToHex, getAddress, isAddress } from "viem";

export const DOMAIN = keccak256(vToHex("TWOLOCKS/v1"));
export const ETH = "0x0000000000000000000000000000000000000000";
export const ACTIONS = Object.freeze(["Drill", "Send", "SetLimit", "ReplaceEveryday", "BreakGlass", "ReplaceBackup"]);
export const ACTION = Object.freeze(Object.fromEntries(ACTIONS.map((a, i) => [a, i])));
const B32 = /^0x[0-9a-fA-F]{64}$/;

function addr(v, what) { if (!isAddress(v, { strict: false })) throw new Error(`${what} is not an address`); return getAddress(v); }
function amount(v, what) { const x = BigInt(v); if (x < 0n || x >= 1n << 256n) throw new Error(`${what} out of range`); return x; }
function bytes32(v, what) { if (!B32.test(v) || /^0x0{64}$/.test(v)) throw new Error(`${what} must be a non-zero 32-byte hex`); return v; }

/** Validate and ABI-encode action parameters. The client checks them here so that a signed call can always be decoded. */
export function encodeParams(action, p = {}) {
  switch (action) {
    case "Drill": return "0x";
    case "Send": return encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint256" }], [addr(p.token ?? ETH, "token"), addr(p.to, "to"), amount(p.amount, "amount")]);
    case "SetLimit": return encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [addr(p.token ?? ETH, "token"), amount(p.limit, "limit")]);
    case "ReplaceEveryday": return encodeAbiParameters([{ type: "address" }], [p.everyday ? addr(p.everyday, "everyday") : ETH]);
    case "BreakGlass": {
      const tokens = (p.tokens ?? []).map((t) => addr(t, "token"));
      if (tokens.length > 32) throw new Error("at most 32 tokens per break glass");
      return encodeAbiParameters([{ type: "address" }, { type: "address[]" }], [addr(p.to, "to"), tokens]);
    }
    case "ReplaceBackup": return encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [bytes32(p.pubSeed, "pubSeed"), bytes32(p.root, "root")]);
    default: throw new Error("unknown action " + action);
  }
}

export function digestOf({ chainId, wallet, index, root, action, params }) {
  if (!(action in ACTION)) throw new Error("unknown action " + action);
  return keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes32" }, { type: "uint8" }, { type: "bytes32" }],
    [DOMAIN, BigInt(chainId), addr(wallet, "wallet"), BigInt(index), bytes32(root, "root"), ACTION[action], keccak256(params)],
  ));
}
