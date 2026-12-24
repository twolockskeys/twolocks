// Byte and hex helpers plus keccak256 (from @noble/hashes).
import { keccak_256 } from "@noble/hashes/sha3";

export const keccak = (b) => keccak_256(b);
export const utf8 = (s) => new TextEncoder().encode(s);

export function toHex(b) {
  let s = "0x";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}
export function fromHex(h) {
  const s = String(h).startsWith("0x") ? String(h).slice(2) : String(h);
  if (s.length % 2 || /[^0-9a-fA-F]/.test(s)) throw new Error("bad hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}
export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** big-endian unsigned integer, `bytes` long */
export function uN(v, bytes) {
  let x = BigInt(v);
  if (x < 0n || x >= 1n << BigInt(8 * bytes)) throw new Error("integer out of range");
  const out = new Uint8Array(bytes);
  for (let i = bytes - 1; i >= 0; i--) { out[i] = Number(x & 0xffn); x >>= 8n; }
  return out;
}
export const u256 = (v) => uN(v, 32);
export function b32(h) {
  const b = typeof h === "string" ? fromHex(h) : h;
  if (b.length !== 32) throw new Error("expected 32 bytes");
  return b;
}
export function randomBytes(n) {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}
export const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Overwrite secret material in place (best effort; JS cannot promise there are no copies). */
export function wipe(...bufs) { for (const b of bufs) b?.fill?.(0); }
