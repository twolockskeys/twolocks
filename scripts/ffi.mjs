// forge ffi bridge (tests only): prints ABI-encoded hex so Solidity can check the JS engine against the contract.
//   node scripts/ffi.mjs keyset <seed> <chainId>                       -> abi.encode(bytes32 root, bytes32 pubSeed)
//   node scripts/ffi.mjs sign <seed> <chainId> <index> <digest>        -> abi.encode(bytes32[67] sig, bytes32[8] path)
import { fromHex } from "../lib/bytes.mjs";
import { buildKeySet, rawSign } from "../lib/keys.mjs";
const [cmd, seedHex, chainId, index, digest] = process.argv.slice(2);
const ks = buildKeySet(fromHex(seedHex), Number(chainId), 0);
const strip = (h) => h.slice(2);
if (cmd === "keyset") process.stdout.write("0x" + strip(ks.root) + strip(ks.pubSeed));
else if (cmd === "sign") {
  const { sig, path } = rawSign(fromHex(seedHex), Number(chainId), 0, Number(index), digest, ks.levels);
  process.stdout.write("0x" + sig.map(strip).join("") + path.map(strip).join(""));
} else process.exit(2);
