// Writes vectors/test-vectors.json: published seeds with the keys and a signature this software must give.
// Checked against an independent Solidity reference in contracts/test/Vectors.t.sol.
import fs from "node:fs";
import { keccak, utf8, toHex, fromHex } from "../lib/bytes.mjs";
import { publicLeaf, sign } from "../lib/wots.mjs";
import { pubSeedOf, secretKey } from "../lib/keys.mjs";
const out = [];
for (const [name, chainId, account] of [["tv1", 4663, 0], ["tv2", 31337, 7]]) {
  const seed = keccak(utf8(`TWOLOCKS test vector ${name}`)), ps = pubSeedOf(seed, chainId, account), leaves = {};
  for (const i of [0, 1, 255]) leaves[i] = toHex(publicLeaf(secretKey(seed, chainId, account, i), i, ps));
  const digest = keccak(utf8(`TWOLOCKS vector digest ${name}`)), index = 5;
  const sig = sign(digest, secretKey(seed, chainId, account, index), index, ps);
  out.push({ name, seed: toHex(seed), chainId, account, pubSeed: toHex(ps), leaves, sign: { index, digest: toHex(digest), sig, sigHash: toHex(keccak(fromHex("0x" + sig.map((s) => s.slice(2)).join("")))) } });
}
fs.mkdirSync("vectors", { recursive: true });
fs.writeFileSync("vectors/test-vectors.json", JSON.stringify(out, null, 1) + "\n");
console.log("wrote vectors/test-vectors.json", out.map((v) => v.name).join(", "));
