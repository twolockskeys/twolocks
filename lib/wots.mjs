// WOTS+ over keccak256, n = 32, w = 16, 67 chains, leaf-separated masks, plus a 2^8 Merkle tree.
// Byte for byte the scheme in contracts/src/WotsVerifier.sol (the mask index is
// written as a full uint256 here instead of the low 4 bytes, same result).
import { keccak, concat, toHex, fromHex } from "./bytes.mjs";

export const LEN1 = 64, LEN2 = 3, LEN = 67, W = 16, HEIGHT = 8, KEYS = 1 << HEIGHT;

/** The 67 base-16 digits: 64 message nibbles (high first) + 3 checksum nibbles. */
export function digits(msgHash) {
  if (msgHash.length !== 32) throw new Error("message hash must be 32 bytes");
  const d = [];
  for (let i = 0; i < 32; i++) d.push(msgHash[i] >> 4, msgHash[i] & 15);
  let csum = 0;
  for (let i = 0; i < LEN1; i++) csum += 15 - d[i];
  d.push((csum >> 8) & 15, (csum >> 4) & 15, csum & 15);
  return d;
}

/** Walk chain i of leaf `leaf` from position `from` to `to`.
 *  mask = keccak256(pubSeed ++ uint256(leaf << 16 | i << 8 | j)); next = keccak256(pubSeed ++ (x xor mask)) */
export function chain(x, leaf, i, from, to, pubSeed) {
  const mbuf = new Uint8Array(64), fbuf = new Uint8Array(64);
  mbuf.set(pubSeed, 0); fbuf.set(pubSeed, 0);
  let cur = x;
  const base = leaf * 65536 + i * 256; // leaf < 2^8 keeps this well inside 2^53
  for (let j = from; j < to; j++) {
    let idx = base + j;
    for (let k = 63; k >= 56; k--) { mbuf[k] = idx % 256; idx = Math.floor(idx / 256); }
    const m = keccak(mbuf);
    for (let k = 0; k < 32; k++) fbuf[32 + k] = cur[k] ^ m[k];
    cur = keccak(fbuf);
  }
  return cur;
}

/** leaf hash = keccak256(pubSeed ++ pk[0] ++ ... ++ pk[66]) */
export const leafHashOf = (pubSeed, pk) => keccak(concat(pubSeed, ...pk));
export const publicLeaf = (sk, leaf, pubSeed) => leafHashOf(pubSeed, sk.map((s, i) => chain(s, leaf, i, 0, 15, pubSeed)));

export function sign(msgHash, sk, leaf, pubSeed) {
  const d = digits(msgHash);
  return sk.map((s, i) => toHex(chain(s, leaf, i, 0, d[i], pubSeed)));
}
export function leafFromSig(msgHash, sig, pubSeed, leaf) {
  if (sig.length !== LEN) throw new Error("signature must have 67 parts");
  const d = digits(msgHash);
  return leafHashOf(pubSeed, sig.map((s, i) => chain(typeof s === "string" ? fromHex(s) : s, leaf, i, d[i], 15, pubSeed)));
}

/** levels[0] = 256 leaves, levels[8] = [root] */
export function merkle(leaves) {
  if (leaves.length !== KEYS) throw new Error("need 256 leaves");
  const levels = [leaves];
  for (let h = 0; h < HEIGHT; h++) {
    const prev = levels[h], next = [];
    for (let k = 0; k < prev.length; k += 2) next.push(keccak(concat(prev[k], prev[k + 1])));
    levels.push(next);
  }
  return levels;
}
export function pathOf(levels, index) {
  const path = [];
  for (let h = 0; h < HEIGHT; h++) path.push(toHex(levels[h][(index >> h) ^ 1]));
  return path;
}
export function rootFrom(leaf, index, path) {
  let node = leaf;
  for (let h = 0; h < HEIGHT; h++) {
    const sib = fromHex(path[h]);
    node = (index >> h) & 1 ? keccak(concat(sib, node)) : keccak(concat(node, sib));
  }
  return node;
}
