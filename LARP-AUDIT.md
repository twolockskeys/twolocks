# LARP audit: every public claim and its evidence (stage 1 + stage 2, 2026-12-23 UTC)

Labels used on the pages: **local fork** = anvil fork of Robinhood Chain on this machine; **demo/practice** = practice ETH
and fresh keys in /app. No users, counts, partners, outside audits, live-chain deployments or token facts are claimed.

## External facts (each source opened by me)
| Claim (page) | Source | Checked |
|---|---|---|
| Public set of research notes on GitHub, last updated 22 Dec 2026 (home) | https://github.com/anthropics/crypto-notes ; GitHub API `pushed_at: 2026-12-22T19:17:42Z` | 200, API read 2026-12-23 |
| Notes are rough, unreviewed ideas, "as is", MIT or CC0 (home, footer, docs) | README of the repo, lines 3 and 5 | read raw README |
| One note looks at a proposed Bitcoin upgrade with a second, hash-based backup key (home) | notes/000011-bitcoin-upgrade/README.md | 200 |
| The backup can spend from the first day; must be derived by your own device, checked, tested (home) | notes/000011-bitcoin-upgrade/04-backup.md, line 7 and section "It can spend from the first day" | 200, raw read |
| Fault table: rebuilding finds a host-added leaf; test vector finds faulty hashing and own derivation; backup spend finds faulty hashing; no check shows the seed is secret; throwaway seed for test spends (docs, drill copy) | 04-backup.md lines 45-53 | raw read |
| Quote on the home note card: "From the first day it shows in every spend, it can itself spend, and every restore depends on it." | 04-backup.md line 7 (raw file re-opened in stage 2, HTTP 200) | exact text |
| Quote: "No check shows that the seed is secret." (home note card) | 04-backup.md line 53 | exact text |
| Stock-token contracts NVDA, TSLA, SPY (fork test, chain.mjs) | symbols read on chain via eth_call on rpc.mainnet.chain.robinhood.com, and in Fork.t.sol logs | 2026-12-23 |
| Robinhood Chain chain id 4663 | `eth_chainId` on the fork of the public RPC; Fork.t.sol asserts it | test pass |

Wording rules kept: "inspired by a public research note" with the link; the footer says nobody named there made, backed
or reviewed Twolocks. No Anthropic/Claude name in product name, domain, title or token text.

## Product claims (evidence in this repo)
| Claim | Evidence |
|---|---|
| Everyday key sends only up to the daily limit per token per UTC day | `test_refusal_everydayOverLimit`, `test_limitResetsAtUtcMidnight`, `testFuzz_everydayNeverExceedsLimit`, `invariant_everydayNeverExceedsDailyLimit`; fork row "over-limit" in data/proof.json |
| Everyday key can lower but not raise a limit | `test_lowerLimitIsInstant`, `test_refusal_everydayCannotRaiseLimit`, `invariant_limitsNeverRise` |
| Everyday key cannot replace the backup | `test_refusal_everydayCannotReplaceBackup`, `invariant_backupUntouched`, fork row "everyday-replaces-backup" |
| Replayed backup signature refused | `test_refusal_replayedBackupSignature`, fork row "replay" |
| Second message on a used one-time key refused, on chain and on the device | `test_refusal_reusedOneTimeKey`, test/unit.test.mjs ledger tests, fork row "reused-key" (client: REUSE) |
| Signature for another wallet or chain refused | `test_refusal_signatureForAnotherWallet`, `test_refusal_signatureForAnotherChain`, fork rows "other-wallet", "other-chain" |
| Break glass retires the everyday key and moves everything in one transaction | `test_breakGlassMovesEverythingAndRetiresEveryday`, `test_breakGlassSkipsABrokenToken` |
| A thief who front-runs break glass gets at most what is left of today's limit | `test_thiefFrontRunsBreakGlass_takesAtMostTheDailyLimit`; Fork.t.sol with real NVDA/TSLA/SPY contracts; fork row in proof.json; /app e2e |
| Local drill uses no key and moves nothing | lib/drill.mjs (`keysUsed: 0`, no chain writes); unit test "drill"; CLI e2e |
| On-chain drill uses exactly one key and records the date | `test_drillRecordsDateAndMovesNothing`; CLI e2e ("255 of 256", "last drill today"); /app e2e ("Last drill: 3 days ago" after a 3-day fork clock skip) |
| Rebuild finds a wrong backup | unit test "drill ... fails for a different seed"; CLI e2e wrong file -> FAIL Rebuild |
| Test vector finds a differing implementation | unit test with a tampered vector; Vectors.t.sol (JS == independent Solidity reference) |
| JS keys and signatures verify on chain | CrossSdk.t.sol (full 256-key set built by lib/keys.mjs via ffi) |
| A relayer cannot burn a key with too little gas | `test_relayerWithTooLittleGasCannotBurnKey`, `test_gasEatingRecipientDoesNotStrandKey` |
| Restore skips 16 keys | unit test "restore skips ahead"; CLI e2e "uses key 17" |
| Building 256 keys takes a few seconds | proof.json `keySetMs` (8172 ms in Node); /app and /proof show their own time (4.6 s in Chrome on 24 Dec) |
| Gas numbers | data/gas.json from Gas.t.sol: local test EVM, execution gas only (labelled so on /proof) |
| No owner, admin, upgrade or fee | contracts/src/TwoLocks.sol has no such state or function |
| Our own audit found five problems, all fixed; no outside audit (/audit, docs/REVIEW.md) | contracts/test/Review.t.sol: 4 tests failed before the fix, pass after; `forge test` 44 passed; `npm test` 18 passed (24 Dec 2026) |

## Stage 2 claims (site, downloads)
| Claim (page) | Evidence |
|---|---|
| Size and SHA-256 of every download are computed from the served file (/download) | server/server.mjs `downloads()` hashes web/dl/* by mtime; numbers match `Get-FileHash` (see LOG.md) |
| The CLI .tgz installs into an empty folder and every command works (/download, /docs) | scripts/pack-test.mjs output in LOG.md and data/pack-test.txt: --version, --help, verify, new, status, drill, drill --onchain --send, restore, verify --signed |
| Not on the npm registry yet; `npm install twolocks` does not work today (/download, /docs) | npm publish was never run; the registry line appears only after /admin saves an npm link (unit test "admin links") |
| Package has no install scripts and no dependencies (/download) | build/pkg/package.json (no "scripts", no "dependencies"); pack test prints both |
| The Windows zip starts with one double click, nothing to install, includes Node.js and anvil with licences (/download) | scripts/win-test.mjs: extracted into an empty folder, started "Start Twolocks.cmd" with only System32 on PATH, browser e2e passed; licences in the zip's licences/ folder |
| Falls back to a blank local chain without internet, labelled so | `node scripts/win-test.mjs --offline` passed; label "local test chain (offline, not a fork)" shown in the app |
| The Windows file is not code-signed; SmartScreen warns (/download, README.txt) | no signing step exists; the warning text is Microsoft's standard SmartScreen dialog wording |
| macOS/Linux: no tested app (/download) | only the Windows zip was tested; the CLI needs only Node.js |
| Thief race bars, refusal rows, drill numbers on the home page | rendered on the server from data/proof.json (local fork run, time shown) |
| "Last drill: 3 days ago" plaque on home | labelled "(practice example)"; the same state is produced by the /app e2e run (3-day practice clock skip) |
| CA, X, GitHub, npm links change without a rebuild; empty links show nothing | unit tests "admin links"; live check in LOG.md (0 plates -> 6 after saving -> 0 after reset) |

## Check of the live site as a visitor, 24 Dec 2026
| Checked on https://twolocks.xyz | Result |
|---|---|
| Whole practice flow, desktop and phone width | every step works, 7 cheats refused |
| /proof replay in the tab | 11 of 11 rows as expected |
| All 15 internal pages and files, 6 outside links | all answer 200 |
| CLI package and Windows zip from empty folders | both pass |
| Fork test with real NVDA, TSLA and SPY contracts | pass |
| Script added by Cloudflare to our pages, blocked by our own policy, one console error per page | fixed: pages are sent with no-transform |

## Things deliberately NOT claimed
quantum-proof, unhackable, unbreakable; any deployment or live address; a token role (shown as "Planned", no ticker, no
buy link while brand.json `launched` is false); any endorsement by a listed company, Robinhood, or the notes' publisher.
