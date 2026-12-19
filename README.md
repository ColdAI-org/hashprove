# HashProve

HashProve checks that an AI reply came from the model that the provider promised, and not from another one.
The provider makes a proof for the reply. You check the proof on your own computer, in about a second.
You do not have to take the provider's word, and the proof does not show the model's weights (the numbers inside the model).
The Hedera network, a public ledger, can keep a record of which model was promised and of when a proof existed.

HashProve is an independent project, not affiliated with or endorsed by Anthropic. It uses Anthropic's FlashProve.

**Status:** HashProve has been [live on Hedera's main network](#on-hederas-main-network) since 2026-12-19, and it is new. We reviewed and
tested it ourselves, and nobody outside the project has audited it. Where a mistake would cost a lot, do not rely on it alone, and read
the [known limits](SECURITY.md#known-limits).

## Only want to seal a chat answer?

A proof has to come from whoever runs the model, and we know of no AI service that gives its customers one yet. That includes ChatGPT and
Claude. But you can seal any text, such as an answer from one of them. You keep a receipt. With it, anybody can check later that exactly
this text existed at that time. It does not show who or which model wrote it. The text stays on your computer.

A seal costs less than a tenth of a cent. The Hedera network takes it from your own account there. Checking is free.

**In the browser:** [hashprove.dev/seal](https://hashprove.dev/seal) does it with HashPack, a free wallet app for phones and for Chrome.
That page also shows how to get HashPack, step by step.

**On the command line**, with Node.js 22.15 or later. `npx` comes with Node.js, and fetches HashProve by itself:

```
npx hashprove account --network mainnet
npx hashprove text seal answer.txt --network mainnet
npx hashprove text check answer.txt.seal.json
```

[docs/TEXTS.md](docs/TEXTS.md) explains it step by step, and [docs/AI-APPS.md](docs/AI-APPS.md) is for doing it inside Claude Code,
Cursor and other AI apps. The rest of this page is about proofs.

## Check a real proof

You need Node.js 22.15 or later. You need no key and no account, and the check itself does not use the network.

```
curl -O https://hashprove.dev/example.bin
npx hashprove check example.bin \
  --commitment 0x7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe \
  --program trustless-ai-1.1.2
```

```
verdict     YES
model       commitment 7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe
program     trustless-ai-1.1.2 (007d9930dab3…)
proof       valid: Succinct's SP1 verifier accepted it on this computer
PASSED (ask the model's maker for its record, not whoever sent the proof; not tied to a prompt and reply; withdrawal not looked up)
```

- `--commitment` says which model you expect. A commitment is a fingerprint of one set of weights.
- `--program` says which checking program you trust. Its key is a fingerprint of that program.
- The words in brackets after `PASSED` say what was not checked, and what is left for you to do.

Get both from a source that you trust, and never from whoever sends you the proof: any program can print `YES`.
With `--program trustless-ai-1.1.0`, the same proof gives `FAILED: the zero-knowledge proof is not valid` and exit code 1.
This example comes from [trustless-ai](https://github.com/trustless-ai/flashprove-onchain-verifier/releases/tag/v1.1.2). It has the
shape of Llama 4 Maverick and made-up weights. It is not a real product's model.

## What a pass does not tell you

- **Not whether the reply is true, safe or good.** A pass only says which model gave it.
- **Not which text it is about**, until you check that too: `not tied to a prompt and reply`. To tie a proof of FlashProve 0.16 to
  a text, you need its proof file (4 to 19 MB), the model's public files, and the prompt and the reply
  [as token numbers](https://github.com/anthropics/FlashProve/blob/v0.16.0/guide/verify-a-proof.md) (a token is a piece of a word).
  For FlashProve 2, your own request and the provider's small file for your reply are enough.
- **Not the whole text, with FlashProve 0.16.** A proof covers the token positions that the request names, and the next token. A
  reply that was cut short passes as a shorter reply. FlashProve 2 covers the whole reply and sees whether it was cut.
- **Not what the model is.** The commitment fixes the weights. The name next to it is the provider's own text.
- **Nothing about other replies** of the same model.
- **Not that the checking program is right.** trustless-ai wrote the one for FlashProve 0.16, and we have not rebuilt it. The one
  for FlashProve 2 is ours, around Anthropic's own checker. Nobody has reviewed either of them or tried to attack them for us. A
  flaw in one could give a false `YES`. [SECURITY.md](SECURITY.md) lists all that you trust.

Making a proof needs the model's weights, so a closed model can be checked only if its operator takes part. It also takes a lot of
computing, as the next table shows.

## Which FlashProve version do I have?

FlashProve makes the first proof of a reply. In a copy of it, the file `VERSION` names the version. If somebody else made your
proof, ask them. HashProve takes proofs from two versions:

| | [FlashProve 0.16](https://github.com/anthropics/FlashProve/tree/v0.16.0) (0.16.0) | [FlashProve 2](https://github.com/anthropics/FlashProve) (0.20.0) |
|---|---|---|
| One proof is about | one reply | a whole batch, up to hundreds of replies |
| `YES` means | every checked token is the model's first choice at its place | every reply has the score 0: it is exactly what the model gives |
| `WITHIN LIMITS` means | the tokens were close enough, under limits that the provider sets | every reply is within FlashProve's rule, but at least one has a score above 0. That is evidence, and not proof |
| FlashProve's own proof | 4 to 19 MB | about 23 MB for a batch. It takes eight NVIDIA H100 |
| Our step from there to the bundle | 1 h 6 min for a small example, 14 h 6 min for a full-size one, on one NVIDIA A100 (measured by trustless-ai) | 7 min for Anthropic's toy, on one NVIDIA A40. We estimate 40 to 45 min for a batch on one A100, and more if the replies were sampled |
| Tried with | two public examples | only Anthropic's toy, because no real batch is public |

With FlashProve 2, a customer does not have to wait for a bundle. The provider can seal a batch as it is and hand out its files.
Then Anthropic's own checker runs on your computer:

```
npx hashprove check receipt.json --batch path/to/batch --request my-requests --model 0.0.TOPIC/N
```

With a bundle, use `check bundle.bin --reply their-file --request my-requests` in its place.
[docs/FLASHPROVE2.md](docs/FLASHPROVE2.md) describes all files.

## How the pieces fit

```
 FlashProve proof, 4 to 23 MB      made on the provider's GPU. Keep it as private as the prompt
      v  a fixed program checks it inside SP1, and SP1 proves that this program ran
 bundle, 484 bytes                 this is what HashProve checks. Padding for contracts makes it a file of 640 bytes
      |-- seal ---------------->   one hash on Hedera, and a private receipt for the client
      |-- publish, inscribe --->   the whole bundle on Hedera, for everybody
      '-- settle -------------->   a contract on Hedera checks the bundle and records the result
```

SP1 is Succinct's zkVM: a virtual machine that also makes a proof of what it ran. [HashProve.sol](contracts/HashProve.sol) follows
[ERC-8274](https://eips.ethereum.org/EIPS/eip-8274), a draft standard for checking AI proofs. It has no owner and takes no fee of
its own. No key can change or delete this contract or a topic, but both have an [expiry date](SECURITY.md#known-limits).

| Job | Hedera service | Why this one |
|---|---|---|
| Seals, model records, withdrawals | Consensus Service | A topic (a public log) with a submit key and no admin key. Only the key's holder can write to it, and no key can change or delete it. The network fixes the order and the time. |
| Checks that other contracts rely on | Smart Contract Service | The only service that can check a proof as part of the network's own agreement. |
| Free reading | Mirror nodes (servers with a copy of the ledger) | No key and no fee. The tool recomputes the log's running hash from message 1. This shows that the log is consistent with itself. It does not show that the log is the real one: a mirror node could invent a whole log. Asking a second mirror node narrows this. |
| Certificates that people show or own | Consensus Service and Token Service | A "hashinal" ([HCS-1](https://hcs-improvement-proposals.pages.dev/docs/standards/hcs-1) file, [HCS-5](https://hcs-improvement-proposals.pages.dev/docs/standards/hcs-5) NFT) holds the whole certificate on the ledger, in a public format. |

## On Hedera's main network

No key can change or delete any of these.

| What | Where |
|---|---|
| HashProve, which checks proofs and records the results | [`0x86A57827CFe6402e9E55d6563D11358D6c9E62d5`](https://hashscan.io/mainnet/contract/0x86A57827CFe6402e9E55d6563D11358D6c9E62d5) |
| The mine, which makes $ANTS from 2026-12-28 on | [`0x9e002401595F8909633f431c2d934A0200b0Ef12`](https://hashscan.io/mainnet/contract/0x9e002401595F8909633f431c2d934A0200b0Ef12) |
| The votes of $ANTS holders | [`0x85A60E27F44f47D04eD73000b965629990fF7ed0`](https://hashscan.io/mainnet/contract/0x85A60E27F44f47D04eD73000b965629990fF7ed0) |
| $ANTS, the token | [`0.0.10991266`](https://hashscan.io/mainnet/token/0.0.10991266) |

The first proof went on record on 2026-12-19. [This transaction](https://hashscan.io/mainnet/transaction/1797685979.890440655) checked
the example from the top of this page, which is from FlashProve 0.16. There is none from FlashProve 2 yet, because no real batch is public.

These two commands compare the contracts with this package, byte by byte:

```
npx hashprove contract --network mainnet
npx hashprove mine status --network mainnet
```

## Private by default

`seal` publishes one 32-byte hash for a whole batch of proofs. Nobody can read from it which model, which prompt, which reply or
how many proofs it stands for. Each client gets a private receipt file.

`publish`, `inscribe` and `settle` make the whole bundle public, for ever, and refuse to run without `--public`. A public bundle
never shows the prompt, the reply or the weights. But with FlashProve 0.16, it gives away **how long the prompt and the reply are**.
`inscribe` can also publish the prompt and the reply, with `--reveal-request` and `--reveal-reply`. See [PRIVACY.md](PRIVACY.md) for
every command.

## Commands

| Command | What it does | Signs |
|---|---|---|
| `check <proof>` | checks a file, a receipt, a public record or a certificate against a model that you name | no |
| `audit <topic>` | reads a provider's whole log and recomputes its running hash | no |
| `inspect <bundle>` | shows what a proof claims, without checking it | no |
| `contract [address]` | compares a deployed HashProve with this package: the code that runs and the code that created it | no |
| `recover <receipt…>` | finishes receipts whose seal was sent but not confirmed | no |
| `text seal <file>` | shows that a text existed now, without showing it to anybody ([docs/TEXTS.md](docs/TEXTS.md)) | yes |
| `text check <receipt>` | shows since when a sealed text has existed | no |
| `account [name]` | makes a key and an account, and says how to pay HBAR in, by card for example | no |
| `mcp` | lets Claude Code, Cursor and other AI apps seal and check for you ([docs/AI-APPS.md](docs/AI-APPS.md)) | with `--network`, for texts |
| `topic` | makes a log that no key can change or delete | yes |
| `model` | records a model: name, commitment and program key | yes |
| `seal <bundle…>` | publishes one hash for a batch, and writes a receipt for each proof | yes |
| `publish <bundle>` | puts the whole proof into the log | yes |
| `inscribe <bundle>` | puts the whole proof into a certificate, with an NFT if you want one | yes |
| `deploy` | deploys the two verifier contracts and HashProve | yes |
| `register` | registers a model with the contract | yes |
| `settle <bundle>` | has the contract check a proof, on record | yes |
| `revoke <model>` | withdraws a model, from the log or from the contract | yes |
| `serve` | seals texts for other people, for example for a whole company ([docs/SERVICE.md](docs/SERVICE.md)) | yes |
| `mine status [account]` | compares the mine, its votes and its token with this package, and shows what an account has earned | no |
| `mine open <bundle>` | names the account that all proofs of your model will pay | yes |
| `mine proof <bundle>` | shows a proof to the mine, for a share of the day's pot | yes |
| `mine claim` | collects what was earned before today | yes |
| `mine vote`, `mine close`, `mine unlock` | vote on a new version with ANTS, count the votes, get the ANTS back | yes |
| `mine launch`, `mine propose`, `mine drop`, `mine collect` | only for the project: launch the mine, propose and drop versions, send the commissions on | yes |

`npx hashprove help` shows all options. To sign, you name a `--network`. The key that signs is the one that `account` made, unless
you name another encrypted key with `--account` or `--keystore`. `account` needs a `--network` too. The other commands read mainnet,
unless you or the receipt of a proof name another network. Exit code 0: passed or done. 1: the evidence is bad. 2: nothing was
decided, or the tool crashed.

## Costs

Hedera's network fees on mainnet, estimated with HBAR at $0.047 on 2026-12-19. Whoever runs a command pays for it from their own
account. The first `text seal` also makes a log, for the price of `topic`. Checking is free, and the project takes no commission
on any of these commands. Before you sign, the tool shows its own estimate, the same or a little higher. GPU time for a proof comes
on top.

| `topic` | `seal`, a whole batch, or `text seal` | `publish` | `inscribe` with an NFT | `deploy`, once | `register` | `settle` |
|---|---|---|---|---|---|---|
| $0.02 | $0.0002 | $0.0006 | $0.06, plus $1.00 once | $0.30 | $0.008 | $0.03 |

## Earn $ANTS with public proofs

$ANTS is a token on Hedera that people earn by putting their proofs on record in public. A contract, the mine, checks each proof and
makes the tokens. There is no other way to make them, and nobody gets any in advance.
[hashprove.dev/miners](https://hashprove.dev/miners) shows the mine live, with its halving schedule, and holders vote there.

- At most 13,011,983 ANTS will ever exist. All proofs of a day share that day's pot, and the pot halves every 91 days.
- A mined proof is public, for good. The project takes a commission of $0.001 for it, in HBAR, and 0.01% of the
  ANTS that it earns.
- Open your model with `mine open` before anybody else sees a proof of it. Otherwise somebody else could decide whom it pays.
- A new version of FlashProve counts only when the project proposes it and $ANTS holders accept it in a vote.

[docs/ANTS.md](docs/ANTS.md) has all the rules, and what the mine cannot know.

$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, $ANT.

## For AI providers

To make proofs for a program key, you need the exact program file behind it. Three known keys are builds of the same checking
program for FlashProve 0.16, by trustless-ai. The fourth is ours, for FlashProve 2. Every one accepts a model of any size.

| Name in this package | Program file | Example proof |
|---|---|---|
| `hashprove-flashprove2-0.1.0` | [in this project](programs/flashprove2), built on one Mac | `fixtures/flashprove2-program`, only of Anthropic's toy, so no contract accepts it |
| `trustless-ai-1.1.1` | [published](https://github.com/trustless-ai/flashprove-onchain-verifier/releases/tag/v1.1.1), built in Docker | `fixtures/small-1.1.1` |
| `trustless-ai-1.1.0` | [published](https://github.com/trustless-ai/flashprove-onchain-verifier/releases/tag/v1.1.0) | `fixtures/small` |
| `trustless-ai-1.1.2` | [not published](https://github.com/trustless-ai/flashprove-onchain-verifier/releases/tag/v1.1.2), so nobody else can make new proofs for it | `fixtures/full-size` |

Then follow [docs/MAINNET.md](docs/MAINNET.md), first on testnet. Steps 1 to 5 there make a log, record your model and seal a proof. The
project's contracts are [on Hedera already](#on-hederas-main-network), so you do not deploy any.

## Tests and credits

`npm test` runs the tool against a stand-in network and a local chain, and `forge test` runs the contract tests. Both need
[Foundry](https://getfoundry.sh). They run HashProve's own contract on a local chain. Succinct's verifier contract behind it
also accepted both GPU-made examples, and refused changed copies, on the mainnet and testnet mirror node EVM, read-only.

Built on FlashProve, [trustless-ai's verifier](https://github.com/trustless-ai/flashprove-onchain-verifier) and Succinct's
[SP1 contracts](https://github.com/succinctlabs/sp1-contracts/tree/v6.1.0), and not affiliated with trustless-ai, Succinct or Hedera
either. License: [Apache-2.0](LICENSE). Credits: [NOTICE](NOTICE).
