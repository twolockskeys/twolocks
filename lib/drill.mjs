// DRILL: prove you still hold a working backup without moving money and without weakening it.
// Adapted from the fault/check table in a public research note (crypto-notes 000011, 04-backup.md, written for
// Bitcoin): rebuilding the keys finds a key set that is not yours; a published test vector finds faulty hashing or a
// different derivation; a real signature finds a signer the chain would reject. No check shows that the seed is secret.
import { fromHex, toHex, randomBytes, keccak } from "./bytes.mjs";
import { KEYS, publicLeaf, sign, leafFromSig } from "./wots.mjs";
import { buildKeySet, secretKey, pubSeedOf, drillSeedOf } from "./keys.mjs";
import { readBackupFile } from "./backup.mjs";

export const CHECKS = Object.freeze([
  { id: "file", name: "Backup file reads", finds: "a corrupt file or a seed copied wrong (check code)", usesKey: false },
  { id: "vector", name: "Test vector", finds: "this software hashing or deriving keys differently from the published reference", usesKey: false },
  { id: "rebuild", name: "Rebuild all 256 keys and compare with the chain", finds: "a key set on the chain that is not yours (wrong seed, wrong file, or keys swapped in at setup)", usesKey: false },
  { id: "roundtrip", name: "Throwaway signature", finds: "a signer and verifier on this device that disagree (uses a drill key, never a real one)", usesKey: false },
  { id: "keys", name: "Keys left and device record", finds: "a backup close to running out, or another device having signed", usesKey: false },
]);
export const ONCHAIN = Object.freeze({ id: "onchain", name: "On-chain drill", finds: "a signature the wallet contract itself would reject; records the drill date on chain", usesKey: true });
export const CANNOT = Object.freeze([
  "No drill shows that the seed is secret. If someone copied your backup file, every check still passes.",
  "A local drill trusts this device's code. The test vector catches known mistakes, not a device built to lie.",
  "Nothing here protects the everyday key, the wallet that pays gas, TLS, or Robinhood Chain itself: those use ordinary elliptic-curve or other non-hash cryptography.",
]);

export const daysSince = (ts, now = Date.now() / 1000) => (ts ? Math.floor((now - Number(ts)) / 86400) : null);

function vectorCheck(vectors) {
  for (const v of vectors) {
    const seed = fromHex(v.seed), ps = pubSeedOf(seed, v.chainId, v.account);
    if (toHex(ps) !== v.pubSeed) return `pubSeed differs for vector ${v.name}`;
    for (const [i, leaf] of Object.entries(v.leaves)) if (toHex(publicLeaf(secretKey(seed, v.chainId, v.account, +i), +i, ps)) !== leaf) return `leaf ${i} differs for vector ${v.name}`;
    const sig = sign(fromHex(v.sign.digest), secretKey(seed, v.chainId, v.account, v.sign.index), v.sign.index, ps);
    if (toHex(keccak(fromHex("0x" + sig.map((s) => s.slice(2)).join("")))) !== v.sign.sigHash) return `signature differs for vector ${v.name}`;
  }
  return null;
}

/** Local drill. `onchain` = { chainId, root, pubSeed, nextIndex, lastDrill } read from the wallet. Uses no key. */
export function localDrill({ backup, onchain, ledger, vectors, onProgress }) {
  const out = [], add = (id, result, detail) => out.push({ ...CHECKS.find((c) => c.id === id), result, detail });
  let f = null;
  try { f = readBackupFile(backup); add("file", "pass", `chain ${f.chainId}, account ${f.account}, check ${f.check}`); }
  catch (e) { add("file", "fail", e.message); }
  const vErr = vectorCheck(vectors);
  add("vector", vErr ? "fail" : "pass", vErr ?? `${vectors.length} published vector(s) reproduced exactly`);
  if (f) {
    if (onchain && f.chainId !== onchain.chainId) add("rebuild", "fail", `file is for chain ${f.chainId}, wallet is on chain ${onchain.chainId}`);
    else {
      const ks = buildKeySet(fromHex(f.seed), f.chainId, f.account, onProgress);
      if (!onchain) add("rebuild", "warn", `rebuilt root ${ks.root}; no wallet read to compare with`);
      else if (ks.root.toLowerCase() === String(onchain.root).toLowerCase() && ks.pubSeed.toLowerCase() === String(onchain.pubSeed).toLowerCase()) add("rebuild", "pass", `root ${ks.root.slice(0, 12)}… matches the wallet`);
      else add("rebuild", "fail", `rebuilt root ${ks.root.slice(0, 12)}… but the wallet trusts ${String(onchain.root).slice(0, 12)}…: this backup cannot sign for this wallet`);
    }
    const ds = drillSeedOf(fromHex(f.seed)), sk = secretKey(ds, f.chainId, f.account, 0), ps = pubSeedOf(ds, f.chainId, f.account), msg = randomBytes(32);
    const ok = toHex(leafFromSig(msg, sign(msg, sk, 0, ps), ps, 0)) === toHex(publicLeaf(sk, 0, ps));
    add("roundtrip", ok ? "pass" : "fail", ok ? "signed and verified a random message with a drill key" : "the signature did not verify on this device");
  } else {
    add("rebuild", "fail", "no readable backup file");
    add("roundtrip", "fail", "no readable backup file");
  }
  if (onchain) {
    const left = KEYS - Number(onchain.nextIndex), unknown = ledger && ledger.known === false, stale = !unknown && ledger?.stale;
    const res = stale ? "fail" : unknown || left < 32 ? "warn" : "pass";
    add("keys", res, `${left} of ${KEYS} backup keys left${unknown ? "; this device has no record of the wallet: run restore before it signs anything" : ""}${stale ? "; the chain is ahead of this device: run restore" : ""}${left < 32 ? "; replace the backup soon" : ""}`);
  } else add("keys", "warn", "no wallet read");
  return { ok: out.every((c) => c.result !== "fail"), checks: out, cannot: CANNOT, keysUsed: 0, lastDrillDays: daysSince(onchain?.lastDrill) };
}
