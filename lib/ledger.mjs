// The used-key ledger: the client-side half of "never sign twice with one one-time key".
// Rules (each one is a refusal with a code, tested in test/ledger.test.mjs):
//   1. Every signature takes a fresh index >= max(ledger floor, chain nextIndex). The ledger entry is SAVED before
//      the signature is made, so a crash after signing can never lead to a second message on the same key.
//   2. Asking for a different message on an index already in the ledger is refused (REUSE). The same message again is
//      allowed: WOTS is deterministic, so it returns the identical signature (safe to resend a stuck call).
//   3. If the chain floor is ABOVE the ledger floor, another device or an old copy signed: refused (STALE) until restore.
//   4. Restore (from the backup file, ledger lost or untrusted): the floor jumps to chain nextIndex + RESTORE_SKIP, so a
//      signature an old device made but never sent can never meet a second one from the same key.
import { KEYS } from "./wots.mjs";
import { rawSign } from "./keys.mjs";
import { digestOf } from "./digest.mjs";

export const RESTORE_SKIP = 16;
export class Refusal extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const keyOf = (chainId, wallet, root) => `${chainId}:${String(wallet).toLowerCase()}:${String(root).toLowerCase()}`;

/** storage: { read(): object|null, write(object): void } (a JSON file in Node, localStorage in the browser) */
export function createLedger(storage) {
  const load = () => storage.read() ?? { v: 1, wallets: {} };
  const rec = (db, k) => (db.wallets[k] ??= { floor: 0, used: {}, restored: [] });

  function status({ chainId, wallet, root, chainNext = 0 }) {
    const r = load().wallets[keyOf(chainId, wallet, root)];
    const floor = r?.floor ?? 0;
    return { known: !!r?.registered, floor, used: Object.keys(r?.used ?? {}).length, stale: chainNext > floor, next: Math.max(floor, chainNext), left: KEYS - Math.max(floor, chainNext) };
  }

  /** Make a one-time signature for `action`. Returns { index, digest, sig, path }. */
  function signOnce({ seed, chainId, account = 0, wallet, root, levels, chainNext, action, params, resendIndex }) {
    const db = load(), r = rec(db, keyOf(chainId, wallet, root));
    if (typeof chainNext !== "number") throw new Refusal("CHAIN", "Read the wallet's nextIndex from the chain first.");
    if (resendIndex !== undefined) {
      const u = r.used[resendIndex];
      const digest = digestOf({ chainId, wallet, index: resendIndex, root, action, params });
      if (!u) throw new Refusal("UNKNOWN", `Key ${resendIndex} was never signed on this device.`);
      if (u.digest !== digest) throw new Refusal("REUSE", `Key ${resendIndex} already signed a different message. A second message would weaken it.`);
      if (chainNext > resendIndex) throw new Refusal("USED", `Key ${resendIndex} is already used on chain.`);
      return { index: resendIndex, digest, ...rawSign(seed, chainId, account, resendIndex, digest, levels) };
    }
    if (!r.registered) throw new Refusal("UNKNOWN_WALLET", "This device has no record of this wallet. If you restored from the backup file, run restore first.");
    if (chainNext > r.floor) throw new Refusal("STALE", `The chain has used keys up to ${chainNext - 1}, but this device only knows up to ${r.floor - 1}. Another device or an old copy signed. Run restore first.`);
    const index = r.floor;
    if (index >= KEYS) throw new Refusal("EXHAUSTED", "All 256 backup keys are used. Replace the backup.");
    if (r.used[index]) throw new Refusal("REUSE", `Key ${index} is already in the ledger.`);
    const digest = digestOf({ chainId, wallet, index, root, action, params });
    r.used[index] = { digest, action, at: new Date().toISOString() };
    r.floor = index + 1;
    storage.write(db); // saved BEFORE the signature exists
    return { index, digest, ...rawSign(seed, chainId, account, index, digest, levels) };
  }

  /** Called once when this device creates the wallet (floor 0). Any other device must use restore. */
  function register({ chainId, wallet, root }) {
    const db = load(), r = rec(db, keyOf(chainId, wallet, root));
    if (r.registered) throw new Refusal("KNOWN", "This wallet is already registered on this device.");
    r.registered = "created";
    storage.write(db);
  }

  /** After restoring from the backup file: skip ahead past anything an old device might have signed. */
  function restore({ chainId, wallet, root, chainNext, skip = RESTORE_SKIP }) {
    const db = load(), r = rec(db, keyOf(chainId, wallet, root));
    const floor = Math.min(KEYS, Math.max(r.floor, chainNext) + skip);
    r.registered = "restored";
    r.restored.push({ at: new Date().toISOString(), from: r.floor, chainNext, to: floor });
    r.floor = floor;
    storage.write(db);
    return { floor, skipped: floor - Math.max(chainNext, 0) };
  }
  return { status, signOnce, restore, register };
}

export function memoryStorage(init = null) { let v = init; return { read: () => (v ? structuredClone(v) : null), write: (o) => { v = structuredClone(o); } }; }
