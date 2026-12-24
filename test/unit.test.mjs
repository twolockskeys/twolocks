// Engine unit tests: WOTS, key set, digest, ledger refusals, backup file, drill.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fromHex, toHex, randomBytes, keccak, utf8 } from "../lib/bytes.mjs";
import { sign, leafFromSig, publicLeaf, digits, rootFrom, pathOf } from "../lib/wots.mjs";
import { buildKeySet, secretKey, pubSeedOf } from "../lib/keys.mjs";
import { digestOf, encodeParams, ETH } from "../lib/digest.mjs";
import { createLedger, memoryStorage, Refusal, RESTORE_SKIP } from "../lib/ledger.mjs";
import { makeBackupFile, readBackupFile, newSeed } from "../lib/backup.mjs";
import { localDrill } from "../lib/drill.mjs";

const vectors = JSON.parse(fs.readFileSync("vectors/test-vectors.json", "utf8"));
const SEED = keccak(utf8("unit seed")), CID = 4663, W = "0x1111111111111111111111111111111111111111";
const KS = buildKeySet(SEED, CID, 0);

test("WOTS: sign/verify round trip, wrong message fails", () => {
  const sk = secretKey(SEED, CID, 0, 3), ps = pubSeedOf(SEED, CID, 0), m = randomBytes(32);
  const sig = sign(m, sk, 3, ps);
  assert.equal(toHex(leafFromSig(m, sig, ps, 3)), toHex(publicLeaf(sk, 3, ps)));
  const m2 = m.slice(); m2[0] ^= 1;
  assert.notEqual(toHex(leafFromSig(m2, sig, ps, 3)), toHex(publicLeaf(sk, 3, ps)));
});
test("WOTS: checksum digits", () => {
  const d = digits(new Uint8Array(32)); // all zero -> checksum 960 = 0x3c0
  assert.deepEqual(d.slice(64), [3, 12, 0]);
  assert.deepEqual(digits(new Uint8Array(32).fill(255)).slice(64), [0, 0, 0]);
});
test("key set: 256 leaves, paths prove every leaf, chain id and account change every key", () => {
  assert.equal(KS.leaves.length, 256);
  for (const i of [0, 1, 127, 255]) assert.equal(toHex(rootFrom(fromHex(KS.leaves[i]), i, pathOf(KS.levels, i))), KS.root);
  assert.notEqual(toHex(pubSeedOf(SEED, 1, 0)), KS.pubSeed);
  assert.notEqual(toHex(secretKey(SEED, CID, 1, 0)[0]), toHex(secretKey(SEED, CID, 0, 0)[0]));
});
test("digest binds chain, wallet, index, root, action, params", () => {
  const p = encodeParams("Send", { token: ETH, to: W, amount: 5n });
  const base = { chainId: CID, wallet: W, index: 0, root: KS.root, action: "Send", params: p };
  const d = digestOf(base);
  for (const change of [{ chainId: 1 }, { wallet: "0x2222222222222222222222222222222222222222" }, { index: 1 }, { root: "0x" + "ab".repeat(32) }, { action: "BreakGlass" }, { params: encodeParams("Send", { token: ETH, to: W, amount: 6n }) }])
    assert.notEqual(digestOf({ ...base, ...change }), d, JSON.stringify(change));
});
test("params are validated before signing", () => {
  assert.throws(() => encodeParams("Send", { to: "nope", amount: 1 }));
  assert.throws(() => encodeParams("ReplaceBackup", { pubSeed: "0x" + "00".repeat(32), root: "0x" + "11".repeat(32) }));
  assert.throws(() => encodeParams("BreakGlass", { to: W, tokens: Array(33).fill(W) }));
});

const signArgs = (chainNext, action = "Drill", params = "0x") => ({ seed: SEED, chainId: CID, wallet: W, root: KS.root, levels: KS.levels, chainNext, action, params });
test("ledger: unknown wallet is refused until created or restored", () => {
  const l = createLedger(memoryStorage());
  assert.throws(() => l.signOnce(signArgs(0)), (e) => e instanceof Refusal && e.code === "UNKNOWN_WALLET");
});
test("ledger: fresh index every time; a different message on a used key is refused; the same message re-signs identically", () => {
  const l = createLedger(memoryStorage());
  l.register({ chainId: CID, wallet: W, root: KS.root });
  const a = l.signOnce(signArgs(0));
  const b = l.signOnce(signArgs(0, "Send", encodeParams("Send", { to: W, amount: 1n })));
  assert.equal(a.index, 0); assert.equal(b.index, 1);
  assert.throws(() => l.signOnce({ ...signArgs(0, "Send", encodeParams("Send", { to: W, amount: 2n })), resendIndex: 0 }), (e) => e.code === "REUSE");
  const again = l.signOnce({ ...signArgs(0), resendIndex: 0 });
  assert.deepEqual(again.sig, a.sig);
  assert.throws(() => l.signOnce({ ...signArgs(1), resendIndex: 0 }), (e) => e.code === "USED");
});
test("ledger: the entry is saved before a signature exists", () => {
  let saved = null;
  const l = createLedger({ read: () => saved && structuredClone(saved), write: (o) => { if (o.wallets[Object.keys(o.wallets)[0]].floor > 0) throw new Error("disk full"); saved = structuredClone(o); } });
  l.register({ chainId: CID, wallet: W, root: KS.root });
  assert.throws(() => l.signOnce(signArgs(0)), /disk full/); // no signature was returned
});
test("ledger: chain ahead of device = STALE; restore skips ahead", () => {
  const l = createLedger(memoryStorage());
  l.register({ chainId: CID, wallet: W, root: KS.root });
  l.signOnce(signArgs(0));
  assert.throws(() => l.signOnce(signArgs(5)), (e) => e.code === "STALE");
  const r = l.restore({ chainId: CID, wallet: W, root: KS.root, chainNext: 5 });
  assert.equal(r.floor, 5 + RESTORE_SKIP);
  assert.equal(l.signOnce(signArgs(5)).index, 5 + RESTORE_SKIP);
  // a restored device with no ledger at all
  const fresh = createLedger(memoryStorage());
  fresh.restore({ chainId: CID, wallet: W, root: KS.root, chainNext: 2 });
  assert.equal(fresh.signOnce(signArgs(2)).index, 2 + RESTORE_SKIP);
});
test("ledger: all 256 keys used -> EXHAUSTED", () => {
  const l = createLedger(memoryStorage());
  l.restore({ chainId: CID, wallet: W, root: KS.root, chainNext: 250, skip: 6 });
  assert.throws(() => l.signOnce(signArgs(256)), (e) => e.code === "EXHAUSTED");
});
test("backup file: check code catches one wrong character", () => {
  const { file } = makeBackupFile({ seed: toHex(SEED), chainId: CID });
  assert.equal(readBackupFile(JSON.stringify(file)).root, KS.root);
  const bad = { ...file, seed: file.seed.slice(0, 10) + (file.seed[10] === "a" ? "b" : "a") + file.seed.slice(11) };
  assert.throws(() => readBackupFile(bad), /check code/);
  assert.throws(() => readBackupFile("{}"), /not a TWOLOCKS backup/);
});
test("drill: passes for the right backup, fails for a different seed, fails for a broken implementation", () => {
  const { file } = makeBackupFile({ seed: toHex(SEED), chainId: CID });
  const onchain = { chainId: CID, root: KS.root, pubSeed: KS.pubSeed, nextIndex: 3, lastDrill: 0 };
  const ok = localDrill({ backup: file, onchain, ledger: { known: true, stale: false }, vectors });
  assert.equal(ok.ok, true); assert.equal(ok.keysUsed, 0);
  const other = makeBackupFile({ seed: newSeed(), chainId: CID }).file;
  const r = localDrill({ backup: other, onchain, ledger: { known: true, stale: false }, vectors });
  assert.equal(r.ok, false); assert.equal(r.checks.find((c) => c.id === "rebuild").result, "fail");
  const tampered = structuredClone(vectors); tampered[0].leaves["0"] = "0x" + "00".repeat(32);
  assert.equal(localDrill({ backup: file, onchain, ledger: { known: true, stale: false }, vectors: tampered }).checks.find((c) => c.id === "vector").result, "fail");
  assert.equal(localDrill({ backup: file, onchain, ledger: { known: true, stale: true }, vectors }).checks.find((c) => c.id === "keys").result, "fail");
});
test("test vectors reproduce", () => {
  for (const v of vectors) assert.equal(toHex(pubSeedOf(fromHex(v.seed), v.chainId, v.account)), v.pubSeed);
});

// ---- site links set from /admin (CA line, X/GitHub/npm coordinates) ----
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createLinks, strip, footLinks, cleanLinks } from "../server/links.mjs";
import * as Rn from "../lib/render.mjs";
test("admin links: empty links show no dead link; CA line hides ticker and buy until launched", () => {
  const empty = cleanLinks({}).links;
  assert.equal(footLinks(empty), "");
  const pre = strip({ ...empty, ca: "0x" + "ab".repeat(20) }, "TWO", false);
  assert.match(pre, /Planned\. Nothing to buy\./);
  assert.doesNotMatch(pre, /TWO|Buy on Pons|0xabab/);
  assert.match(strip(empty, "TWO", true), /posted here at launch/);
  const live = strip({ ...empty, ca: "0x" + "ab".repeat(20), pons: "https://ponsfamily.com/launchpad/x" }, "TWO", true);
  assert.match(live, /\$TWO CA/); assert.match(live, /Buy on Pons/);
});
test("admin links: save with the password, coordinates appear, bad npm link refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twolocks-links-")), salt = crypto.randomBytes(16);
  fs.writeFileSync(path.join(dir, "admin.json"), JSON.stringify({ salt: salt.toString("hex"), hash: crypto.scryptSync("pw-test", salt, 64).toString("hex") }));
  const L = createLinks(dir);
  assert.equal(L.save("ip", { password: "nope", x: "a" })[0], 401);
  assert.equal(L.save("ip", { password: "pw-test", npm: "https://evil.example/twolocks" })[0], 422);
  const [s, o] = L.save("ip", { password: "pw-test", x: "@twolocks_x", github: "https://github.com/someone/twolocks", npm: "https://www.npmjs.com/package/twolocks" });
  assert.equal(s, 200); assert.equal(o.links.x, "twolocks_x");
  const coords = footLinks(L.read());
  assert.equal((coords.match(/class="soc"/g) || []).length, 3);
  assert.match(coords, /x\.com\/twolocks_x/); assert.match(coords, /npmjs\.com\/package\/twolocks/);
  // the npm install line switches from the .tgz to the registry only once the npm link is set
  assert.match(Rn.npmCmd([{ file: "twolocks-0.1.0.tgz" }], cleanLinks({}).links), /\.\/twolocks-0\.1\.0\.tgz/);
  assert.equal(Rn.npmCmd([], L.read()), "npm install -g twolocks");
  fs.rmSync(dir, { recursive: true, force: true });
});
