# Internal audit, 24 December 2026

Done by the project itself, not by an outside firm. It covers contracts/src (TwoLocks.sol, WotsVerifier.sol), the
server and the production dependencies. Nothing is deployed to the live chain. Each contract finding was first shown
by a failing test (contracts/test/Review.t.sol), then fixed.

| # | Severity | Finding | Fix | Test |
|---|---|---|---|---|
| 1 | High | Break glass sent with too little gas could retire the everyday key, use a backup key and leave a token with an expensive transfer behind. Anyone who saw the signed call could submit it that way. | 400k gas must be left before every transfer, otherwise the whole call reverts and the signature stays unused. | test_starvedBreakGlassCannotLeaveTokenBehind |
| 2 | Medium | The same trick on a backup Send used up a one-time key without moving the token. | Same check. | test_starvedSendOfHeavyTokenCannotBurnKey |
| 3 | Medium | Installing a backup set the wallet had used before put the counter back to 0, so its old signatures worked again. Needs a valid backup signature. | The wallet remembers every set and refuses one it has seen. | test_oldKeySetCannotComeBack |
| 4 | Low | A backup Send or break glass to the zero address destroyed the ETH. | Refused. | test_nothingIsSentToTheZeroAddress |
| 5 | Low | The server kept rate-limit entries for every visitor address without clearing old ones. | Old entries are cleared. | none |

## Known and accepted
- The limit is per UTC day: a stolen everyday key can spend one limit just before 00:00 UTC and one just after.
- If both keys are lost the money stays locked for good. There is no recovery.
- A transfer that needs more than 300k gas fails inside a backup action.
- The everyday key is an ordinary Ethereum key and does not rest on hash functions alone.

## Run it
`cd contracts && forge test` runs all contract tests.
