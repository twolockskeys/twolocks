# Public repo layout (no remote created yet)

What goes in a public repo, and what stays on this machine (.gitignore enforces it).

| Path | Public | What |
|---|---|---|
| contracts/src/ | yes | TwoLocks.sol, TwoLocksFactory, WotsVerifier.sol |
| contracts/test/ | yes | unit, fuzz, invariant, vectors, cross-SDK (ffi), fork, gas |
| contracts/lib/forge-std | yes (or as a submodule) | Foundry std library |
| lib/ | yes | JS engine: WOTS, key derivation, digest, ledger, backup file, drill, chain reads, ops, the scripted refusal run (replay.mjs) and the in-browser practice chain (practice-chain.mjs) |
| cli/twolocks.mjs | yes | CLI: status, drill, verify, new, restore (unpublished) |
| server/ | yes | local server, API, admin links |
| web-src/, web/*.html, web/site.css, web/img, web/fonts | yes | site pages, styles, the mark still (webp), token logos, brand files, fonts with OFL licences (web/js is a build output) |
| pkg-src/ | yes | npm package entry, types, README (built into build/pkg by scripts/pack.mjs) |
| win-src/ | yes | Windows practice app launcher, start script, README, Node.js + Foundry licences |
| logos-orb/ | yes | five orb marks, contact sheet, PICK.txt (the mark in use) |
| docs/ | yes | SPEC.md and the README images |
| web/dl/, build/ | no | download files and build output (npm run dist) |
| scripts/ | yes | build, fork, refusals, vectors, abi, ffi, shots, lighthouse, admin-password, look and og (pictures, icons), pack, win, export-repo, tests for pack/win/repo |
| test/ | yes | node unit tests, practice chain vs anvil, browser e2e (/app and /proof), CLI fork e2e |
| vectors/test-vectors.json | yes | published test vectors |
| README.md, LICENSE | yes | |
| LARP-AUDIT.md | yes | every public claim and its evidence |
| data/ | no | fork runs, proof.json, gas.json, admin hash, links, lighthouse |
| ADMIN-PASSWORD.txt | no | secret |
| BRIEF*, SHARED.md, STAGE*.md, ASSET-PROMPTS.md, LOG.md, REPORT.md, assets-src/, assets-old-theme/ | no | owner workflow and source photographs |

`node scripts/export-repo.mjs` writes this tree to repo/twolocks/ (whitelist + secret scan); `bash scripts/repo-test.sh` tests a
clean copy (npm ci, build, unit, forge). Inside repo/twolocks: `git init`, commit, then add your remote yourself.
Set the GitHub link in /admin only after the repo exists.
