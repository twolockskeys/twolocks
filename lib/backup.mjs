// The backup file. It holds the backup seed: whoever has it controls the wallet. Made on the user's own device;
// TWOLOCKS never asks for an existing seed phrase or private key and never sends this file anywhere.
import { keccak, utf8, concat, toHex, fromHex, b32, randomBytes } from "./bytes.mjs";
import { buildKeySet } from "./keys.mjs";

export const KIND = "twolocks-backup";
const checkOf = (seed) => toHex(keccak(concat(utf8("TWOLOCKS-CHECK/v1"), b32(seed)))).slice(2, 10);
/** 64 hex characters in 16 groups of 4, for writing on paper, plus an 8-character check. */
export const paperForm = (seedHex) => fromHex(seedHex) && seedHex.slice(2).match(/.{4}/g).join(" ");

export function newSeed() { return toHex(randomBytes(32)); }

export function makeBackupFile({ seed, chainId, account = 0, wallet = null, onProgress }) {
  const ks = buildKeySet(fromHex(seed), chainId, account, onProgress);
  return { file: { kind: KIND, v: 1, chainId, account, seed, check: checkOf(seed), pubSeed: ks.pubSeed, root: ks.root, wallet, made: new Date().toISOString() }, keySet: ks };
}

/** Parse and check a backup file (JSON text or object), or a paper seed ("abcd ef01 ..." + check). */
export function readBackupFile(input) {
  let f = input;
  if (typeof input === "string") { try { f = JSON.parse(input); } catch { throw new Error("The backup file is not readable JSON."); } }
  if (!f || f.kind !== KIND || f.v !== 1) throw new Error("This is not a TWOLOCKS backup file (version 1).");
  const seed = "0x" + String(f.seed).replace(/^0x/, "").replace(/\s+/g, "").toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(seed)) throw new Error("The seed in the backup file must be 64 hex characters.");
  if (f.check !== checkOf(seed)) throw new Error("The check code does not match the seed: a character was copied wrong.");
  if (!Number.isInteger(f.chainId) || !Number.isInteger(f.account ?? 0)) throw new Error("chainId/account missing.");
  return { ...f, seed, account: f.account ?? 0 };
}
export { checkOf };
