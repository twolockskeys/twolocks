# TWOLOCKS spec (v1)

No outside audit; our own findings are in REVIEW.md. The code is the reference; this file is a map.

## Wallet (contracts/src/TwoLocks.sol)
- State: `everyday`, `pubSeed`, `root` (Merkle root of 256 one-time public keys), `nextIndex` (floor), `lastDrill`,
  `limit[token]`, `spent[token][day]`, `day = block.timestamp / 86400`.
- `spend(token, to, amount)`: `msg.sender == everyday != 0` and `spent + amount <= limit`. Token `0x0` = ETH.
- `lowerLimit(token, l)`: everyday only, `l < limit`.
- `backup(action, params, index, sig[67], path[8])`: anyone sends; requires `nextIndex <= index < 256`;
  `digest = keccak256(abi.encode(keccak256("TWOLOCKS/v1"), chainid, wallet, uint64 index, root, uint8 action, keccak256(params)))`;
  `MerkleTree.rootFrom(WotsVerifier.leafFromSig(digest, sig, pubSeed, index), index, path) == root`.
  Then `nextIndex = index + 1`, then the action runs through `try this.run(...)`. A failed action emits
  `ActionFailed` and the key stays used; if the failure left less than 1/63 of the gas, or less than 400k gas was left before a transfer, the call reverts (`OutOfGas`)
  so a relayer cannot burn a key by sending too little gas. Transfers inside actions are capped at 300k gas.
- Actions: 0 Drill (), 1 Send (token, to, amount), 2 SetLimit (token, limit), 3 ReplaceEveryday (address),
  4 BreakGlass (to, address[] tokens <= 32: everyday = 0, sweep tokens then ETH, failures skipped),
  5 ReplaceBackup (pubSeed, root: floor back to 0; a root this wallet used before is refused, `RootUsedBefore`).
  Send and BreakGlass refuse the zero address (`ZeroRecipient`).

## One-time signatures (contracts/src/WotsVerifier.sol, lib/wots.mjs)
WOTS+ over keccak256, n = 32, w = 16, len = 64 + 3.
`mask(l,i,j) = keccak256(pubSeed ‖ uint256(l<<16 | i<<8 | j))`, `F(x) = keccak256(pubSeed ‖ (x xor mask))`,
`leaf = keccak256(pubSeed ‖ pk[0..66])`, Merkle node `keccak256(left ‖ right)`, height 8.

## Derivation (lib/keys.mjs, contracts/test/Helpers.sol `Keys`)
```
pubSeed = keccak256("TWOLOCKS-PUB/v1" ‖ seed ‖ uint64 chainId ‖ uint32 account)
keySeed = keccak256("TWOLOCKS-KEY/v1" ‖ seed ‖ uint64 chainId ‖ uint32 account ‖ uint32 index)
sk[i]   = keccak256(keySeed ‖ uint8 i)
drill seed = keccak256("TWOLOCKS-DRILL/v1" ‖ seed)
check code = first 4 bytes of keccak256("TWOLOCKS-CHECK/v1" ‖ seed)
```
Test vectors: vectors/test-vectors.json (made by scripts/vectors.mjs, checked by contracts/test/Vectors.t.sol).

## Ledger (lib/ledger.mjs)
Saves `{index: digest}` before signing. Refusals: UNKNOWN_WALLET, STALE (chain floor above device floor), REUSE
(different digest on a used index), USED, EXHAUSTED. Same digest on the same index re-signs identically.
Restore: floor = max(device floor, chain nextIndex) + 16.

## Drill (lib/drill.mjs)
Local: file + check code, test vectors, rebuild 256 keys and compare root/pubSeed with the chain, throwaway signature
with the drill seed, keys left / device record. Uses no key. On-chain: a Drill action, uses one key, sets `lastDrill`.
