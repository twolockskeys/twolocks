# twolocks

A wallet with two keys: an everyday key that may spend up to a daily limit, and a backup key made of hash-based
one-time signatures (WOTS+ over keccak256, 256 keys in a Merkle tree) for everything else. This package is the
command line tool and the engine behind it, for the Twolocks wallet contract on Robinhood Chain (chain id 4663).

**Not audited. Research software.** The backup signature rests on keccak256 only; the everyday key, the account that
pays gas, Robinhood Chain itself and TLS do not. Nobody should call this "quantum-proof".

This tool never asks for a seed phrase or private key you already have. `twolocks new` makes a fresh backup file on
your own machine.

## Install

Not on the npm registry yet. Install from the `.tgz` file:

```
npm install -g ./twolocks-0.1.0.tgz
twolocks --help
```

Needs Node.js 20 or newer. No install scripts, no runtime dependencies (viem and @noble/hashes are bundled).

## Commands

```
twolocks verify                                    check the published test vectors (no network)
twolocks new --out my-backup.json                  make a fresh backup file; keep it offline
twolocks status <wallet> [--rpc URL]               keys left, last drill, limits and balances
twolocks drill <wallet> --backup FILE [--rpc URL]  local drill: uses no key, moves nothing
twolocks drill <wallet> --backup FILE --onchain    also sign an on-chain drill (uses 1 of 256 keys)
twolocks restore <wallet> --backup FILE            new device: skip 16 keys past the chain's floor
```

Without `--rpc` it reads Robinhood Chain through public RPCs, read only. A transaction is sent only with
`drill --onchain --send`, and only to a local RPC such as an anvil fork on 127.0.0.1.

## What a drill can and cannot show

The local drill checks that the file reads, that this code matches the published test vector, that the 256 keys
rebuilt from your file match the key set the wallet trusts, that a throwaway signature verifies, and how many keys
are left. No drill can show that nobody else has a copy of your backup file.

## Library

```js
import { newSeed, buildKeySet, localDrill, digestOf } from "twolocks";
```

Types are in `index.d.ts`.

## Credit

Inspired by a public research note, crypto-notes note 000011 (https://github.com/anthropics/crypto-notes), which is
a set of rough, unreviewed working ideas shared as is. Nobody named there made, backed or reviewed this package.

MIT licence.
