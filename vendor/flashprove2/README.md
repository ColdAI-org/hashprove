# Files from Anthropic's FlashProve 0.20.0

`src/flashprove2.js` checks FlashProve 2 proofs with Anthropic's own verifier. Everything here is theirs and unchanged,
except for the last three rows.

| File | What it is | SHA-256 |
|---|---|---|
| `fv.wasm` | the verifier `fv`, built from `proved/`. Anthropic's file `SUMS` has the same checksum | `ec76ef484c4de279191b31f49f9678c2a7a3ee68b5b1dda98920ef81ef9b01fb` |
| `run.mjs` | runs `fv.wasm` with several threads, from `proved/web/` | `cecb7b48edf180703a33ae0135e5f6ac5daac3402b30479eb990a18f3c8a1fc6` |
| `LICENSE` | Apache License 2.0 | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |
| `NOTICE` | what FlashProve took from others. Some texts that it names are for parts that aren't here | `a57ceac6720e9ec0e5eb25f3edfcb9f4e0eb957459a918402dc94480bc9eb835` |
| `licenses/` | the two texts named in `NOTICE` whose code is in `fv.wasm` | see `NOTICE` |
| `plans.json` | the verifier keys that count: digest, name and length key, with Anthropic's toy marked | made by `plans.mjs` |
| `plans.mjs` | makes `plans.json` from FlashProve's `proved/programs.sums` | ours |
| `README.md` | this page | ours |

`fixtures/flashprove2` is Anthropic's toy: `examples/stored`, with its plan and programs from `proved/stored`. We changed
its file `requests`, which now has `stops`.

## Make them again

On Linux, in FlashProve's folder `proved/` (its `README.md` says what that takes):

```sh
sh build.sh fetch && sh build.sh wasm   # gives out/fv.wasm
shasum -a 256 out/fv.wasm
```

```sh
node plans.mjs PATH/TO/proved/programs.sums > plans.json
```

`fv.wasm` here was built twice on a Mac with the same compiler, nightly-2026-02-27, and had Anthropic's checksum both
times. `build.sh` needs three changes for that: leave out its two tests for Linux, compile `web/narrow.rs` for the Mac
itself, and write `mv -f` for `mv -fT`. Besides Anthropic's code, the file holds Rust's standard library and the crates
cfg-if 1.0.4, libc 0.2.178, dlmalloc 0.2.11, hashbrown 0.16.1 and rustc-demangle 0.1.27, all under the MIT or Apache-2.0
license.
