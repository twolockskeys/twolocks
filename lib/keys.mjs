// Backup key derivation. One fixed, labelled way, from a 32-byte backup seed that the user's own device makes:
//   pubSeed  = keccak256("TWOLOCKS-PUB/v1" ++ seed ++ uint64 chainId ++ uint32 account)
//   keySeed  = keccak256("TWOLOCKS-KEY/v1" ++ seed ++ uint64 chainId ++ uint32 account ++ uint32 index)
//   sk[i]    = keccak256(keySeed ++ uint8 i)                     i = 0..66
// Chain id and account go into every key, so one seed never gives the same one-time key to two wallets or chains.
// The drill seed (for test signatures that never touch the real keys) is keccak256("TWOLOCKS-DRILL/v1" ++ seed).
import { keccak, utf8, concat, uN, toHex, fromHex, b32 } from "./bytes.mjs";
import { LEN, KEYS, publicLeaf, merkle, pathOf, sign } from "./wots.mjs";

const TAG_PUB = utf8("TWOLOCKS-PUB/v1"), TAG_KEY = utf8("TWOLOCKS-KEY/v1"), TAG_DRILL = utf8("TWOLOCKS-DRILL/v1");

export const pubSeedOf = (seed, chainId, account = 0) => keccak(concat(TAG_PUB, b32(seed), uN(chainId, 8), uN(account, 4)));
export function secretKey(seed, chainId, account, index) {
  if (!(index >= 0 && index < KEYS)) throw new Error("key index out of range");
  const ks = keccak(concat(TAG_KEY, b32(seed), uN(chainId, 8), uN(account, 4), uN(index, 4)));
  const sk = [];
  for (let i = 0; i < LEN; i++) sk.push(keccak(concat(ks, Uint8Array.of(i))));
  return sk;
}
export const drillSeedOf = (seed) => keccak(concat(TAG_DRILL, b32(seed)));

/** Rebuild all 256 one-time public keys and the root. `onProgress(done, total)` is called every 16 leaves. */
export function buildKeySet(seed, chainId, account = 0, onProgress) {
  const pubSeed = pubSeedOf(seed, chainId, account), leaves = [];
  for (let k = 0; k < KEYS; k++) {
    leaves.push(publicLeaf(secretKey(seed, chainId, account, k), k, pubSeed));
    if (onProgress && (k + 1) % 16 === 0) onProgress(k + 1, KEYS);
  }
  const levels = merkle(leaves);
  return { pubSeed: toHex(pubSeed), root: toHex(levels.at(-1)[0]), leaves: leaves.map(toHex), levels };
}
/** Rebuild only the tree levels from stored leaves (no secrets needed). */
export function levelsFromLeaves(leaves) { return merkle(leaves.map((l) => fromHex(l))); }

/** Raw one-time signature (no reuse protection: use ledger.signOnce, never this, for real keys). */
export function rawSign(seed, chainId, account, index, digest, levels) {
  const sk = secretKey(seed, chainId, account, index);
  return { sig: sign(b32(digest), sk, index, pubSeedOf(seed, chainId, account)), path: pathOf(levels, index) };
}

/** Same as buildKeySet, but yields to the event loop every 4 leaves so a page stays responsive. */
export async function buildKeySetAsync(seed, chainId, account = 0, onProgress) {
  const pubSeed = pubSeedOf(seed, chainId, account), leaves = [];
  for (let k = 0; k < KEYS; k++) {
    leaves.push(publicLeaf(secretKey(seed, chainId, account, k), k, pubSeed));
    if ((k + 1) % 4 === 0) { onProgress?.(k + 1, KEYS); await new Promise((r) => setTimeout(r, 0)); }
  }
  const levels = merkle(leaves);
  return { pubSeed: toHex(pubSeed), root: toHex(levels.at(-1)[0]), leaves: leaves.map(toHex), levels };
}
