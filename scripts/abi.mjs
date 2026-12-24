// Copies the ABIs and factory bytecode from contracts/out into lib/artifacts.json (run after `forge build`).
import fs from "node:fs";
const w = JSON.parse(fs.readFileSync("contracts/out/TwoLocks.sol/TwoLocks.json")), f = JSON.parse(fs.readFileSync("contracts/out/TwoLocks.sol/TwoLocksFactory.json"));
fs.writeFileSync("lib/artifacts.json", JSON.stringify({ walletAbi: w.abi, factoryAbi: f.abi, factoryBytecode: f.bytecode.object }));
console.log("lib/artifacts.json written");
