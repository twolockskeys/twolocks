# Twolocks

One key for every day. One for the day it breaks.

| | |
|---|---|
| Site | [twolocks.xyz](https://twolocks.xyz) |
| X | [@twolockskeys](https://x.com/twolockskeys) |
| Contract address | posted here at launch |
| Audit | [our own, five problems found and fixed](docs/REVIEW.md) |

![The Twolocks home page: the mark in glass with a steel core, and 256 backup keys around it.](docs/img/home.jpg)

A smart wallet for Robinhood Chain with two keys. The **everyday key** (a normal Ethereum key) sends up to a daily
limit per token. The **backup key** (256 hash-based one-time keys, WOTS+ over keccak256) is needed for everything else:
sending more, raising a limit, replacing a key, and **break glass**, which retires the everyday key and moves everything
out in one transaction. A **drill** checks that you still hold a working backup without moving money.

**No outside audit.** Our own findings and fixes: [docs/REVIEW.md](docs/REVIEW.md). Contracts, engine, CLI, local server and a site whose practice mode runs the real wallet contract
inside the browser tab. Nothing is deployed to the live chain.

Inspired by a public research note ([crypto-notes, 000011-bitcoin-upgrade, 04-backup.md](https://github.com/anthropics/crypto-notes/blob/main/notes/000011-bitcoin-upgrade/04-backup.md)),
which the publisher shares "as is" as unreviewed working ideas. Nobody named there made, backed or reviewed this project.

![The practice page: one status sentence, one next step, the steps on the left and the practice wallet on the right.](docs/img/practice.png)

## Quick start
Needs Node.js 22+ (the CLI package alone: 20+). [Foundry](https://getfoundry.sh) is needed for the contract tests and the local fork.
```
npm ci
npm start                                # builds web/, then http://127.0.0.1:5730  (/app = practice mode, no fork needed)
npm test                                 # engine unit tests + practice chain == anvil check
npm run test:forge                       # contract tests (unit, fuzz, invariant, vectors, cross-SDK, gas)
npm run test:e2e                         # browser: the whole /app flow on the practice chain in the tab (WIDTH=390 for a phone)
node test/proof.e2e.mjs                  # browser: /proof replay in the tab, compared with forge and the recorded run
npm run fork                             # LOCAL FORK of Robinhood Chain on 127.0.0.1:8546 (anvil), keep it running
npm run refusals                         # replay the refusals on the fork -> data/proof.json
FORK_RPC=https://rpc.mainnet.chain.robinhood.com npm run test:fork   # fork test with real stock-token contracts
```
Contracts changed? `cd contracts && forge build && cd .. && node scripts/abi.mjs` copies the ABIs and bytecode into
lib/artifacts.json, which both the fork scripts and the in-browser practice chain use.
`npm run admin-password` makes a fresh /admin password in ADMIN-PASSWORD.txt (gitignored). /admin saves the CA, X,
GitHub and npm links into data/links.json; every page shows them without a rebuild, and an empty link shows nothing.

## Run it on a public network
```
node scripts/public-run.mjs --net testnet --key ../testnet-key.json        # makes a gas account and shows its address
node scripts/public-run.mjs --net testnet --key ../testnet-key.json --go   # needs 0.004 ETH, writes data/public-run.json
```
It deploys the factory and sends real transactions, refused calls included. /proof shows the run with explorer links
once data/public-run.json exists. Keep the key file outside the repo.

## Practice mode
`lib/practice-chain.mjs` is a small EIP-1193 node that runs in the browser tab: the compiled contracts from
`contracts/out` run in `@ethereumjs/evm` (MPL-2.0, used unmodified), Cancun rules, chain id 4663, practice gas at price
0. `test/practice-chain.test.mjs` runs one fixed script on it and on Foundry's anvil and requires identical gas for
every transaction, identical refusals and identical balances. The local fork stays available as a second option.

## Art and brand files
- `web-src/js/glass.js` draws the mark in three.js; `web-src/js/home.js` draws the 256 keys around it.
- `node scripts/look.mjs glass` makes the still picture for phones, `node scripts/og.mjs` the icons and link preview.
  Both need Chrome and a server on port 5731.

## Downloads (built locally, not published)
```
npm run dist        # web/dl/: CLI package .tgz, Windows practice zip, source zip
npm run test:pack   # install the .tgz into an empty folder, run every command (needs npm run fork)
npm run test:win    # unzip the Windows app into an empty folder, start it, run the practice flow
```
The npm package is built in build/pkg by scripts/pack.mjs. It is not published: run `npm publish` there yourself
when you are ready. The Windows zip is not code-signed.

## CLI
```
npm install -g ./web/dl/twolocks-0.1.0.tgz   # or: node cli/twolocks.mjs ...
twolocks verify                                  # test vectors
twolocks new --out my-backup.json                # fresh backup file, made on this machine
twolocks status <wallet> [--rpc URL]
twolocks drill <wallet> --backup my-backup.json  # local drill: no key used, nothing moves
twolocks drill <wallet> --backup my-backup.json --onchain   # signs a Drill call (uses 1 key)
twolocks restore <wallet> --backup my-backup.json           # new device: skip 16 keys
```
The CLI sends transactions only to a local fork (`--send` with a localhost `--rpc`). It never asks for a seed phrase
or private key you already have.

## What rests on hash functions
Only the backup signatures and the key set (keccak256). The everyday key, the account that pays gas, Robinhood Chain
itself, TLS and your device do not. Do not call this quantum-proof.

## Layout
contracts/ (Foundry), lib/ (engine and practice chain), cli/, server/, web-src/ to web/, pkg-src/ (npm package),
win-src/ (Windows app), scripts/, test/, vectors/, logos-orb/ (marks), docs/ (SPEC.md, README images),
repo/LAYOUT.md, LARP-AUDIT.md.

## Licence
MIT, see LICENSE. Bundled third-party code keeps its own licence: viem and @noble (MIT), @ethereumjs (MPL-2.0),
fonts (SIL OFL 1.1, texts in web/fonts).
