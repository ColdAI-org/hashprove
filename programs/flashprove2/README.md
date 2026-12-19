# FlashProve 2 inside SP1

This program runs Anthropic's own verifier for FlashProve 2 (release 0.20.0) in the SP1 zkVM and puts 128 bytes of public
values behind its answer. A contract can then rely on a Groth16 proof of 356 bytes in place of a batch proof of 23 MB.
[docs/FLASHPROVE2.md](../../docs/FLASHPROVE2.md) fixes every byte of the input hashes, the tree and the public values.

## What a proof says

Somebody has a batch proof that Anthropic's verifier accepts, for the model and the batch whose hashes stand in the public
values. Every reply in the tree under the root was opened and checked by that verifier. The verdict is about these replies:

| | |
|---|---|
| 1 | all pass and all are exact |
| 2 | all pass, and at least one is only within FlashProve's limits |
| 3 | at least one doesn't pass |
| 4 | the plan is Anthropic's toy, so this says nothing about any model |

If anything is wrong with the input, there are no public values and no proof.

It does **not** say

- which model it is. Whoever pins a model hash has to check its plan, weights and commitments once with Anthropic's `fv`.
- anything about requests of the batch that weren't opened, or how many were. Fillers hide that number.
- who sent the replies, when, or who picked the seed.
- what FlashProve only finds over many replies: its rule for groups and its test for padded texts.

## What is here

- `verifier/`: Anthropic's plain verifier, byte for byte. `sh verifier/check.sh` recomputes its checksum `sources`. It is
  compiled as Anthropic does, with overflow checks on and panic = abort. Anthropic has proofs about this code in Lean, a language
  for proofs. They would say nothing about an edited file, so nobody should edit these. The proofs do not cover everything:
  Anthropic's own [proved/README.md](https://github.com/anthropics/FlashProve/blob/main/proved/README.md) says what they leave out
  and what they trust. It also says that a hostile author of the code could still get false proofs accepted.
- `guest/`: the program. It takes only plans on Anthropic's list, which `guest/plans.sh` copies from `verifier/programs.sums`.
- `format/`: leaves, tree, model, batch, verdict and public values, without SP1.
- `host/`: the tool `fp2`. `fp2 run` runs the program without a proof and writes the customers' files. `fp2 prove` makes the proof.
- `second.py`: the formats once more, written from the specification alone, to compare with.

## Build

    sh build.sh          # out/hashprove-flashprove2, its SHA-256 and its key
    sh build.sh twice    # builds a copy in another folder too, and compares

This needs rustup and SP1 6.10.0. The result should be

    sha256 6a4c0929f6787dd115568dc02bcba748ae69d7f2c3c48267e053a0acdc477d3b
    key    0x00f8bc5b5f065e8e7ef5fcaa4ca9aaaa863aa31be6bc0c0e4a07243e86fe3cf3

Both came out the same in another folder and with another folder of cargo's, all on one Mac (arm64). Linux is untested. A build
with other bytes has another key, and contracts that pin this one refuse its proofs. So make proofs with this very file.

## Test

    FLASHPROVE=/path/to/flashprove-0.20.0 cargo test --release          # formats, program, Anthropic's own tests
    cd host && FLASHPROVE=/path/to/flashprove-0.20.0 cargo test --release   # the built program in SP1's executor: 10 minutes
    python3 -I second.py ../../fixtures/flashprove2-program /path/to/flashprove-0.20.0

Anthropic publishes only a toy, so the whole way is tested on that: the honest input gives verdict 4, and each of 42 changed
inputs gives none. Among these are a changed byte in every file, another prompt, another reply, a plan that isn't on the list,
a repeated slot and unsorted stops. The verdicts 1 to 3 are tested in `format/` alone.

## Measured

In SP1's executor, for the toy: 872,142,883 cycles, no precompiles.

| Part | Cycles | |
|---|---|---|
| the batch's proof | 393 M | 45% |
| the weights' one-time proof | 349 M | 40% |
| the safeguard's one-time proof | 71 M | 8% |
| digests of plan, programs and proof | 59 M | 7% |
| the reply's rule, leaf and tree | 0.1 M | |

By function, 37% of it is BLAKE2b, 37% sums and products modulo the prime 2^128 - 9·2^32 + 1, 8% a binary field, and most of the
rest the interpreter for the plan's programs. SP1 could only speed these up through changes to Anthropic's code, and then the proofs
in Lean would say nothing about it any more. Link-time optimisation over one unit saves 9.6%. Higher limits for inlining save under
1%, and from 1000 on they double the program's size, so they are off.

**An estimate for full size.** No real batch is published. But a verifier does the same work on any bytes of the right length if
its checks don't stop it. So we ran a throwaway copy with the checks off on made-up bytes, with Anthropic's real programs. On the
toy, this gives the true count for the batch's proof to 0.1%, and 9% too much for the weights' one-time proof.

| Plan, at its shortest length | Batch with one greedy reply |
|---|---|
| `fastest`, 344 requests | 15.9 G cycles |
| `hidden`, 288 shared slots | 17.8 G |
| `bf16`, 104 requests | 21.3 G |
| `hidden-bf16`, 104 requests | 34.7 G |

- Another greedy reply of 1,000 tokens adds only 6 M cycles, so all 344 of them make 18 G.
- **Every token sampled at a temperature above 0 adds about 40 M** (measured under `fastest`). 500 such tokens cost more than the
  whole batch, so few sampled replies should go into one proof.
- Plans for longer texts cost more. By Anthropic's own times, `fastest` at 256K takes 8 times as long as at 1K.

trustless-ai's published run made a Groth16 proof of 27.0 G cycles in 66 minutes on one NVIDIA A100 with 80 GB, with the same
SP1. At that rate a `fastest` batch with greedy replies takes 40 to 45 minutes, and every 1,000 sampled tokens
100 minutes more. This time is much less certain than the cycles: the program and its mix of instructions differ.

The verifier's heap peaks at 73 to 140 MB for a full batch. SP1's executor took 2.2 GB for the toy, and 4.6 GB at
one look during a full batch.

**The proof about the toy.** `fp2 prove` made it on 2026-12-19, on one NVIDIA A40 with 48 GB and a server with 96 processor threads:
5 minutes on the GPU, which took 26 GB of its memory, and 2 minutes on the processor for the last step, Groth16. The first run also
loads 6 GB of SP1's circuit files. The result is
[fixtures/flashprove2-program/bundle.bin](../../fixtures/flashprove2-program/bundle.bin). Succinct's verifier contract accepts it, on a
local chain and on Hedera's test network, and refuses it with one changed digit, with other public values and under another key.

    cd host && cargo build --release --features cuda,sp1-sdk/native-gnark   # Linux, with an NVIDIA GPU, Go and clang

Without `native-gnark`, the last step needs Docker.

## Not tested

- A real batch, for want of one. So verdicts 1, 2 and 3 have never come out of the program itself.
- Building the program itself on Linux. The proof used the file in `out/`, which comes from a Mac.
- Nobody outside has audited the program.

`verifier/` is Anthropic's work under Apache 2.0, with parts under CC0, ISC and MIT. See its LICENSE, NOTICE and `third_party/`.
