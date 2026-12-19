# FlashProve 2 in HashProve: the formats

HashProve takes proofs from two versions of Anthropic's FlashProve:

| | FlashProve 0.16 | FlashProve 2 (0.20.0) |
|---|---|---|
| One proof covers | one token position or one reply | a batch, up to hundreds of replies |
| Its yes says | the reply is exactly what the committed model gives | each reply has a proven score. Score 0 means exact. Above 0 it is close to the model's own choices, which is evidence and not proof |
| HashProve's checking program | trustless-ai's, see `src/programs.json` | our own, in `programs/flashprove2` |
| What goes on the ledger or to a customer | 484 bytes | the same 484 bytes |

This page fixes every byte that the FlashProve 2 side adds. The Rust program, the JavaScript client and the tests
all follow it.

**Notation.** `H` is SHA-256. `F` is FlashProve's own digest of a file, the one its tools print as `digest` (below).
`‖` joins bytes. `u8`, `u32` and `u64` are little-endian. A quoted text stands for its ASCII bytes, and `\0` is one zero
byte. Digests are 32 raw bytes wherever they are hashed.

## FlashProve's file digest, `F`

The first 32 bytes of BLAKE2b-512 of the file. One exception: if the length of the file modulo 128 is odd and its last
byte is `0x40`, hash the file followed by 41 zero bytes and one byte `0x40` instead. (FlashProve keeps such inputs apart
from its proofs of work: `proved/src/hash.rs`, `finish_plain`.)

## The model

FlashProve 2 pins a model with three digests: `plan` (the digest `F` of the verifier's file `plan`), `weights` (what
`fv` takes as `id=`) and `safeguard` (`gid=`).

```text
model = H("HashProve/flashprove2-model/v1\0" ‖ plan ‖ weights ‖ safeguard)
```

`model` is the commitment in model records, in contracts and in public values. The same weights under two plans, for
example for two lengths of requests, are two models.

A plan counts only if it stands in Anthropic's list `proved/programs.sums` of FlashProve 0.20.0 as a plan for batches.
Lines with a dot in the last column are twins and don't count. The first line, `stored`, is the toy. Our program carries
this list and refuses every other plan: whoever writes a plan of their own can have anything accepted.

Whoever pins a model must have checked its plan against the model's spec once, with Anthropic's `fv` and `spec=`, because
one commitment to weights can serve two functions.

## The batch

```text
batch = H("HashProve/flashprove2-batch/v1\0" ‖ model ‖ F(proof) ‖ places)
```

`proof` is the batch's proof file. `places` is `F(layout)`, or 32 zero bytes without a layout or with an empty one.
`batch` is the input hash in public values and contracts. It doesn't depend on which replies of the batch are opened, so
a batch counts once, whoever opens what.

## A reply

The leaf of one opened reply:

```text
leaf = H("\0HashProve/flashprove2-reply/v1\0"
         ‖ u32 slot
         ‖ u32 class                 the score's class, 0 to 41
         ‖ u8 passed                 1 if the reply passes FlashProve's rule for a single reply, else 0
         ‖ u64 bits                  the safeguard's bits
         ‖ seed                      32 bytes
         ‖ u32 temperature
         ‖ u32 n ‖ n × u32           the prompt's tokens
         ‖ u32 m ‖ m × u32           the reply's tokens
         ‖ u32 s ‖ s × u32           tokens that stop a reply, ascending, none twice
         ‖ u32 k ‖ k × u32           tokens that close a channel, ascending, none twice
         ‖ u64 limit                 the most tokens asked for, or 2^64 - 1 for no limit
         ‖ u32 a ‖ a bytes           the receipt
         ‖ u32 b ‖ b bytes           the opening)
```

`slot` is the number in bytes 1 to 4 of the receipt. The receipt holds 40 random bytes that only the provider and this
customer know, so nobody can test guesses of a reply against the public root.

The customer's request is a line of a `requests` file as FlashProve has them, with `prompt`, `reply`, `seed`,
`temperature` and `stops`. Without `closed`, that list is empty, and without `limit` there is none. A request can't be
opened if it has no `stops`, because then nobody can say whether the reply is whole, or if the reply is longer than the
`limit`. A `number` may be missing. If there is one, it must be the slot.

`passed` is FlashProve's rule for one reply (`proved/src/reading.rs`), with the ending read from `stops` and `closed`. The
leaf has no place for FlashProve's keys `cut`, `unlisted`, `ending` and `piece`, so a request that carries one of them
can't be opened. A seed of 32 bytes `ff` marks a piece of a longer text, and such a reply never passes.

The class gives the score of a reply of `m` tokens, as in FlashProve:
`G = min(2816·m, (m + 128)·[0, 4, 8, 16, 32, 64, 2816][class mod 7])`,
`K = min(m, [0, 1 + ⌊m / 1024⌋, m][⌊class / 7⌋ mod 3])`, `E = ⌊class / 21⌋ mod 2`.
A reply is **exact** if it passes and `G = 0`. For short replies several classes give the same score. The program takes any
class that the plan lists, and our tools write the lowest one with that score, as Anthropic's do.

`stops`, `closed` and `limit` come from the customer's own request. They decide whether a reply is whole, so a customer
must compute the leaf with their own.

The output hash is the root of a tree over the leaves, in the order of their slots, each slot at most once. Fillers bring
their number up to a power of two:

```text
filler = H("\0HashProve/flashprove2-filler/v1\0" ‖ 32 random bytes)
node   = H(0x01 ‖ left ‖ right)
```

Fillers stand behind the replies. The program hashes them itself and never takes a finished hash for one. Any power of two
up to 2^20 is allowed, not only the next one, so a provider can hide how many replies were opened.

## Public values

128 bytes, in FlashProve's `FPV1` layout as trustless-ai defined it, so every HashProve contract takes both versions:

| Bytes | Value |
|---|---|
| 0–3 | `FPV1` |
| 4–7 | `00 01 00 00` |
| 8 | verdict |
| 9–15 | zero |
| 16–47 | `model` |
| 48–79 | `batch` |
| 80–111 | root of the replies |
| 112–127 | zero |

The program opens at least one reply, and its verdict is

- **4, NOT A VERIFICATION**, under the toy plan, whatever the replies are. No contract accepts it.
- else **3, NO**, if a reply doesn't pass the rule. This accuses nobody: it may be cut short.
- else **1, YES**, if all opened replies are exact.
- else **2, WITHIN LIMITS**.

If Anthropic's verifier refuses a proof, or anything in the input breaks a rule of this page, there are no public values
and no proof can be made.

Anthropic's command line makes some checks around its verifier, and the program makes them too:

- The plan's first line is the checksum of the sources, two spaces and `sources`, and nothing more. The next three lines
  are the digests of the three program files.
- The plan's note begins with `build TOY ` for the toy, and for no other plan.
- Bytes 0, 1 and 34 to 65 of the proof are zero, and so are bytes 165 to 184 of each receipt. The verifier doesn't read
  them, so without this check a copy with other bytes there would count as another batch.

**What the program leaves out,** and whoever relies on a verdict 2 must know: FlashProve's rule for groups (30 or more
replies at one temperature), its test for padded texts, and the flags over judges' bits. All of these need more than one
batch or the texts. FlashProve itself calls a few replies that pass one by one "consistent, too few to judge".

It also can't know who picked the seed. At a temperature above 0, whoever picks the seed alone can pick the reply with it,
even one of score 0. FlashProve's tools draw the seed from both sides.

## The file for a customer

With a bundle, a provider sends each customer one JSON object for each of their replies:

```json
{"hashprove": "flashprove2-reply-v1", "plan": "<hex>", "weights": "<hex>", "safeguard": "<hex>",
 "index": 0, "path": ["<hex>"], "class": 0, "passed": true, "bits": 7, "receipt": "<hex>", "opening": "<hex>"}
```

`index` is the leaf's place in the tree, and `path` the hashes beside its way to the root, from the bottom. `bits` is at
most 2^53 - 1, the largest number that JSON carries exactly. The file is as private as the reply.

## The folder of a batch

To check the original proof, or to seal a batch, our tools take one folder. Its names are those of FlashProve's own tools,
so it is put together by copying:

| Path | What | Where it comes from |
|---|---|---|
| `proof`, `receipts`, `keep/`, and `layout` if there is one | the batch's proof, its receipts and the one-time proofs | `OUT/verifier` of `./fp prove` |
| `proved/<name>/` | `plan` and the three `.program` files, unpacked | FlashProve 2, checked against its list of plans |
| `kit/spec`, or `kit/to1K.spec` and the like | the plan's spec | FlashProve 2, checked against the plan |
| `ids` | JSON with `weights` and `safeguard`, for the provider's seal | the provider |

## Sealing a batch without a bundle

A customer with the original proof doesn't need our program: Anthropic's own verifier checks it on a laptop. What is
missing then is a public record that this batch existed, for this model, at this time. For that, a seal takes

```text
leaf = H("\0HashProve/batch-seal/v1\0" ‖ salt ‖ model ‖ batch)
```

in the same trees as other seals, with a random `salt` of 32 bytes. Its receipt:

```json
{"hashprove": "batch-receipt-v1", "salt": "<hex>", "plan": "<hex>", "weights": "<hex>", "safeguard": "<hex>",
 "batch": "<hex>", "index": 0, "path": ["<hex>"], "network": "mainnet", "topic": "0.0.1", "sequence": 1,
 "hashscan": "https://hashscan.io/mainnet/transaction/<time of the message>"}
```

Every customer of a batch may get the same receipt. It gives away nothing but the model and the batch's hash.
