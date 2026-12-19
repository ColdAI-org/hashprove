# Security

**Status on 2026-12-19:** version 0.1.1, live on Hedera's main network. The [known limits](#known-limits) are at the end of this page.

- **Nobody from outside has audited HashProve.**
- **One check is still open.** Nobody has tried to attack the checking programs for us. There are two, one for each version of
  FlashProve. They run inside SP1, and every bundle rests on one of them.

**Found a flaw?** Please tell us before you tell everybody: on GitHub, open this repository, then **Security**, then **Report a
vulnerability**. Nobody can repair the contracts, so a warning may be all that we can give.

A pass says one thing: the program behind this key checked a FlashProve proof for the model behind this commitment, and it printed
`YES`. What that is worth depends on the things below.

## What you trust when a check passes

| You trust | Why | What you can do |
|---|---|---|
| **The commitment** | It says which model you expect. The provider alone chose the model behind it. | Get it before you send your prompt, from a place that shows everybody the same one, such as the model record in the provider's public log. Never take it from whoever sends the proof. |
| **The program key** | The proof shows that the program with this key printed `YES`. A program that always prints `YES` has a key too. | Read the `program` line of the output. It shows a name for the four keys that this package knows, and a bare key for every other one. For such a key, the words in brackets after `PASSED` say that this package does not know the program. |
| **The checking program** | For FlashProve 0.16, trustless-ai rewrote its verifier in the language Rust. **We have not reviewed this program**, and it does not do every check of the original yet (see [Known limits](#known-limits)). For FlashProve 2, the program is ours: it runs Anthropic's own verifier, byte for byte, and [a small part around it](programs/flashprove2). Nobody else has reviewed that part. Nobody has tried to attack either program for us. Whoever finds a flaw in one, or in SP1, could make a false `YES`. | Read its source, or ask somebody you trust to review it. |
| **The program file** | Three known keys belong to three builds of trustless-ai's program. We have not rebuilt any of them from source. So we have not shown that a published file belongs to the published source. Ours came out the same twice, in two folders on one Mac. Nobody has tried it on another computer. | Rebuild it, or ask somebody you trust who has. |
| **FlashProve 0.16.0** | Its page calls it a research artifact that is not maintained. Its authors write that [nothing is proved of the programs that most users run](https://github.com/anthropics/FlashProve/blob/v0.16.0/guide/verify-a-proof.md#what-acceptance-means), only of a verifier written in the proof language Lean. | Read its [known limits](https://github.com/anthropics/FlashProve/blob/v0.16.0/guide/known-limits.md). |
| **FlashProve 2** | Anthropic released it [as research, and does not maintain it](https://github.com/anthropics/FlashProve). Parts of its verifier are proved in Lean, and [its page](https://github.com/anthropics/FlashProve/tree/main/proved) says what the proofs do not cover. | Read that page. |
| **SP1 and its trusted setup** | SP1 runs the checking program and makes the proof of it. The last proof is of the kind Groth16. This kind needs secret numbers once, at the start. Succinct made them together with several other people. If all of them kept their part and worked together, they could make false proofs. If one of them threw the part away, nobody can. | Read [SP1's security model](https://docs.succinct.xyz/docs/sp1/security/security-model). |
| **This package and the packages that it installs** | `check` runs Succinct's compiled verifier contract on your computer. Its code is the same as that of Succinct's contract on Ethereum and Base. | Read the code. |
| **A mirror node, for the log** | It tells you what is in the log: the model record, a withdrawal, the order and the time of a seal. | See "Mirror nodes" below. |

You do not have to trust:

- the provider, for the question which model gave the reply
- a mirror node, for the question whether a proof is valid: your own computer checks that
- whoever deploys the contracts: HashProve has no owner, no pause and no upgrade, and `contract` compares a deployed copy with this
  package. "Checking a contract" below says what this check rests on.

## What you trust for a text seal

A text seal shows that a text existed at a time, and nothing about a model. [docs/TEXTS.md](docs/TEXTS.md) explains it.

| You trust | Why | What you can do |
|---|---|---|
| **Hedera's clock** | The network sets the time of the message. | Nothing. |
| **SHA-256**, the method behind the hash | If somebody could find two texts with the same hash, they could swap them. Nobody is known to have done that. | Nothing. |
| **A mirror node** | It shows you the message and its time. It could invent both. | Ask a second one: give `--mirror` twice. |

`text seal` looks up on Hedera what it wrote, and shows `SEALED` only if the message fits your text.

**The key on your computer** can spend what is in your account. With a password of your own, the file alone is worth little to a
thief. With `account --keep-password`, the password lies in a second file on the same computer, because an AI app cannot type it.
Then every program that you run can read both, and spend what is in the account. So pay in only a little, and use another key for
larger sums. `hashprove mcp` has no tool that sends money to anybody, and writes one message every 10 seconds at most.

Before you pay by card, compare the number of the account on the page with the one that the tool shows.

**On the website, with HashPack**, the key stays in HashPack, and the page never sees it. HashPack shows each transaction before you
approve it. A log can cost 10 cents at most, and a seal 1 cent: these limits stand in what you sign. You trust the website to seal the
text that you typed. So after each seal, it looks up on Hedera what was written, and checks the receipt with the same code as
`text check`. You can check it again on the command line.

**A service** that somebody runs for other people ([docs/SERVICE.md](docs/SERVICE.md)) adds nothing to the list above. `text seal`
looks up on Hedera what the service says it did. The service can refuse to seal, or be slow. But it cannot choose the time, and it
cannot pass off a seal of another text as yours. In ChatGPT and Claude on the web, you see only what the service says. There, check
the receipt yourself.

**A payment to a service**, with the standard x402. About $0.001 is at stake each time.

- The service takes the payment processor's word that a payment went through. The processor is Blocky402, unless the service chose
  another one. If it is wrong, the service has sealed a text for nothing.
- The payer signs the amount and the receiver, so the processor can change neither. The tool never signs more than one cent for a
  request, and only a plain transfer to the account that the bill names.
- The seal comes first and the payment after it. So a seal that fails costs nothing. But if the connection breaks at the very end,
  or if a service is dishonest, you can have paid without getting a receipt.

## Mirror nodes

A mirror node is a server with a copy of the ledger. Everybody can run one. The tool recomputes the log's running hash from
message 1. This finds messages that were changed, dropped, added or moved. It shows that the log is consistent with itself. It
does not show that the log is the real one: a mirror node could invent a whole log with matching hashes. It could also hide
messages from you, for example a withdrawal.

A second, independent mirror node narrows this. Give `--mirror` twice in one run, each time with another address. The tool reads the
whole log from the first one. The second has to show the same keys and memo of the topic, the same NFT, and the same running hash at
the end of the log. That hash covers all messages, so the tool does not read them twice. If the second one shows another running
hash, the answer is `FAILED`, with the words `has another history`. If it shows more or fewer messages, or if anything else differs,
it is `NO VERDICT`.

With one mirror node, `check` says in the brackets that only one was asked. `audit` ends with `UNBROKEN from message 1 to` the last
message `as shown by` that server. It adds that this one could hide newer messages, and how to ask a second one.

## Checking a contract

`contract` follows the address of a HashProve contract to the two verifier contracts behind it. For all three it checks that:

- the code that runs there is the code of this package, byte for byte
- the code that created the contract is the code of this package too, with the same values passed to it
- no key outside the contract can delete it.

Then the deployed verifier has to accept a real proof, and to refuse the same proof with one bit changed.

The first point alone would not be enough. A contract is created by code that runs one time, the constructor. A dishonest
constructor could write false entries into the contract's storage, for example a model that its provider never registered, and
still leave our exact code behind.

This check rests on two servers. The JSON-RPC relay (a server that passes calls on to Hedera) reports the code that runs and answers
the trial. The mirror node reports the code that created the contract, and the keys. If that matters to you, ask several mirror
nodes: give `--mirror` and an address for each one. All of them have to show the same. To ask another relay, set `HASHPROVE_RPC` to
its address.

`register` and `settle` make the same check before they sign anything, and stop if it fails. `revoke` makes it too, but only warns
you, because you must always be able to withdraw a model. A contract from another version of this package does not pass, when that
version holds other code.

## What an attacker could try

| Attack | What stops it |
|---|---|
| Change a proof or the values in it | The check fails, with exit code 1. |
| Send a proof of another, cheaper model | The check fails: `the proof is about another model`. |
| Send a proof from a program that always prints `YES` | Its key is another one. This helps only if you look at the key. With `--model`, the key comes from the provider's own record. If this package does not know the key, the words in brackets after `PASSED` say so. |
| Send an old proof, or a proof about another text | Tie the proof to your text: pass `--request`, `--reply`, `--flashprove-proof` and `--model-files` together. `--request` takes FlashProve's request file (all tokens of the prompt and the reply, and the positions to check). `--reply` takes its token file (one token, after the last position). [Make both from your own text](https://github.com/anthropics/FlashProve/blob/v0.16.0/guide/verify-a-proof.md). |
| Change, delete or insert messages in a log | Hedera does not allow it for a topic without an admin key. If a mirror node shows a changed log, the running hash does not fit. |
| Write into somebody else's log | Only the holder of the submit key can write. |
| Withdraw somebody else's model | In a log, a withdrawal counts only from the account that wrote the model record. In the contract, only the address that registered the model can withdraw it. So use the same account for your own withdrawals. With another one, the tool stops and sends nothing. |
| Say that a proof was sealed earlier than it was | The network sets the time of every message. The time shows when the proof was sealed, not when the reply was made. |
| Show you a receipt for a text as if it were one for a proof | `check` refuses it. It is another kind of receipt. |
| Give you a receipt from another log | Read the `sealed` line. It names the topic and the account that paid. `check` does not compare them with the provider's log. If others can write to the log or delete it, the words in brackets say so. |
| Put control characters into a receipt, so that your screen shows a false `PASSED` | The tool shows characters that nobody can see as codes. In a script, read the exit code or `--json`, and never the text. The exit code of `check` is 0 only after a real pass. |
| Give you a topic that charges for each message | Hedera [lets a topic charge a fee of its own](https://docs.hedera.com/native/consensus/submit-message). The tool refuses to write into such a topic. |
| Settle one proof twice | The contract refuses. One proof settles one task for each caller. |
| Copy your `settle` transaction and be first, or use your task ID | It does not matter. A proof names no caller, so everybody can settle a public proof once, for themselves. Each caller has its own list of tasks and proofs. |
| Give a good proof too little gas, so that it seems bad | The contract stops with `NotEnoughGas` and records nothing. |
| Burn a lot of gas with a broken proof | The contract gives the proof check 600,000 gas at most. If the check uses up all of it, the contract stops with `CheckIncomplete` and records nothing. |
| Register your commitment in the contract | Anybody can, but only under their own address. The model ID covers that address, so it is another ID. Get the ID from the provider. |
| Deploy a changed contract | `contract` finds every difference, and a key that could delete the contract. |
| Deploy our exact code with false entries already in its storage | `contract` also compares the code that created the contract, as the mirror node reports it. The contract itself answers `UnknownModel` for an entry whose fields do not belong to its model ID. |
| Show a certificate with a false name, text or picture | Its maker chooses all of them. Run `check` on the NFT: it checks the proof inside, and says that the name and the text are the maker's own words. |
| Read your signing key | The tool takes a key only from an encrypted file, never from the command line or the environment. The password protects the file, so make it long. |

## What nothing stops

- **A provider that proves only some replies.** The other replies can come from any model.
- **A provider that makes several replies and shows you the one that suits.** A seal does not show that it was the only one for a
  prompt.
- **A provider that commits to a bad model.** The commitment fixes the weights. It does not say whose model it is, or how good it
  is. The name in a model record is free text.
- **A new commitment for another model.** [Nothing public
  shows](https://github.com/anthropics/FlashProve/blob/v0.16.0/guide/verify-a-proof.md#when-the-commitment-id-changes) that two
  commitments stand for the same weights.
- **A reply that was cut short, with FlashProve 0.16.** It passes as a shorter reply. FlashProve 2 sees whether it was cut.
- **A reply that is wrong or harmful.** It can still come from the promised model.
- **A flaw in FlashProve, in the checking program, in SP1 or in HashProve.** Whoever finds one could make a false `YES`. There is
  no brake. The contract always uses the verifier for SP1 6.1.0 that it was deployed with, and nobody can stop, change or repair
  it. Succinct's own
  [gateway contract](https://github.com/succinctlabs/sp1-contracts/blob/v6.1.0/contracts/src/SP1VerifierGateway.sol) can freeze a
  broken version, but HashProve does not use it. Providers can withdraw their models, and everybody has to move to a new contract.
- **An open question about SP1.** In May 2026, a [notice of high severity](https://github.com/advisories/GHSA-vj64-rjf3-w3v7) was
  published about Plonky3, a library that SP1 is built from. It is about the code that draws the random challenges of a proof. Plonky3
  has repaired it. SP1 6.10.0 has its own copy of that code, without this repair. The notice does not say whether SP1's proofs are
  affected, and on 2026-12-19 we found no public answer from Succinct. We cannot answer it either. It concerns everybody who relies on
  SP1 6. A [second notice](https://github.com/advisories/GHSA-3g92-f9ch-qjcm), of low severity, is about the same library's hashes.
- **A stolen signing key.** The thief can write to your log, withdraw your models and spend the money in the account. They cannot
  change what is in the log already. You cannot give the topic a new key. You have to start a new topic and tell your clients.

## `YES` and `WITHIN LIMITS`

With FlashProve 0.16, `YES` means that every checked token is the model's first choice at its place. `WITHIN LIMITS` is a weaker
answer. The tokens were close enough, under limits from the provider's own settings, and that
[does not say that the reply is the model's](https://github.com/anthropics/FlashProve/blob/v0.16.0/docs/limits.md#within-limits).

With FlashProve 2, each reply has a score. `YES` means that every checked reply has the score 0: it is exactly what the model gives.
`WITHIN LIMITS` means that every reply is within FlashProve's rule, but at least one has a score above 0. That is evidence, and not
proof.

`check` refuses `WITHIN LIMITS` unless you add `--allow-within-limits`. Then the last line begins with `WITHIN LIMITS (`. `PASSED`
is for `YES` alone. `register` counts only `YES` unless you choose `--accept within-limits` or `--accept both`.

## What to know about FlashProve 2

- **A few replies within the limits say little.** FlashProve's own tool calls fewer than 30 "too few to judge". For 30 or more at
  one temperature, it has a stronger rule for the whole group. HashProve does not check that rule. For this, use Anthropic's tool
  `fp`.
- **A proof does not show who picked the seed.** At a temperature above 0, whoever picks the seed alone can pick the reply with it,
  even one with the score 0. FlashProve's own tools draw the seed from both sides.
- **The plan decides what a proof is about.** Whoever writes a plan of their own can have anything accepted. So HashProve takes only
  the plans on Anthropic's list for version 0.20.0, and it refuses the toy on that list.
- **The same weights can be used in two ways.** So check a model's plan against its description once, with Anthropic's `fv`, before
  you rely on its commitment.
- **Nobody has seen a real batch pass here.** The only public example is Anthropic's toy. We tested with that and with made-up
  values. On 2026-12-19 we made [a real proof](fixtures/flashprove2-program/bundle.bin) about the toy. Succinct's verifier contract
  accepts it, also on Hedera's test network. It says `NOT A VERIFICATION`, so HashProve's contract refuses it, as it should.

## $ANTS

[docs/ANTS.md](docs/ANTS.md) has the rules. Before you mine or vote, know what you trust:

- **The mine's code.** `mine status` says `GENUINE` only if the mine, its votes and its token are the ones of this package: the code
  that runs, the code that created it, and the token's keys. It takes the list of programs, the commission's account and the account
  that proposes from the mine itself, and shows them to you. The package cannot know whether they are the right ones.
- **Every program on the list.** The mine pays for each proof that one of them accepts. Whoever can make a false proof for one earns
  ANTS until the project drops the program. Nobody can drop the last one that counts.
- **The account that proposes.** It can drop all programs but one, at once. It can add none without a vote. But with a tenth of all
  ANTS, and nobody against it, it can win that vote alone
  ([what that could lead to](docs/ANTS.md#what-you-should-know-before-you-mine)).
- **Whoever shows a model's first proof.** They decide which account its proofs pay. Open your model before you hand out a proof.
- **No outside audit** of [AntsMine.sol](contracts/AntsMine.sol) and [AntsVote.sol](contracts/AntsVote.sol) has been done. Nobody
  can repair or stop them after the launch.

$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, $ANT.

## Before you rely on a provider

1. Run `audit` on its log. It must say `nobody can edit or delete it` and `only its key holder`.
2. Read the model record in the output. Decide whether you accept its commitment and its program key.
3. Keep the number of that record, such as `0.0.12345/1`. A record cannot change.
4. Check every receipt with `--model` and that number. Read the `program` line, the `sealed` line and the words in brackets each
   time. With `--commitment` and `--program` in place of `--model`, the tool does not look for a withdrawal, and says so in the
   brackets.

## If your own contract uses HashProve

- **Read the answer of `verify`.** It returns `false` for a bad proof, and does not stop the transaction.
- **An error is no answer.** The contract stops with `NotEnoughGas` or `CheckIncomplete` when it could not finish the check. One
  cause is a proof with a point that is not on its curve. An error means "no verdict". Never take it for "the proof is bad".
- **Leave about 700,000 gas for the check.** Hedera
  [pays back gas that is not used](https://docs.hedera.com/evm/development/gas-fees).
- **Read the event `Outcome`.** It names the caller. A proof names no caller, and the event `VerificationCompleted` does not either.
- **One shared contract is one caller.** All who settle through it share one list of tasks and proofs.
- **The contract can fill up.** Hedera lets one contract keep 16,384,000 storage words. Each settled proof takes two of them, and
  each model up to four. When all are used, `register` and `verify` stop working for everybody. `check` and `checkProof` store
  nothing, so they go on. If your contract must never be blocked, call one of these two, and keep your own list of used proofs, by
  their input hash. The comments REPEATS and SPACE in [HashProve.sol](contracts/HashProve.sol) say more.
- **`checkProof` knows no withdrawal.** You give it the commitment and the program key, and not a registered model.
- **The chain is a text.** The event `VerificationCompleted` and its digest name the chain in the format CAIP-2, such as
  `eip155:295` for Hedera's main network.

## Known limits

- The checking program for FlashProve 0.16 does not do every check of FlashProve's own verifier. Its file
  `rust-verifier/fp-core/src/verifier/run_stage.rs` says: ["Not yet ported: the `q9`/`h9` no-overflow conditions and a few
  checks"](https://github.com/trustless-ai/flashprove-onchain-verifier/blob/v1.1.2/rust-verifier/fp-core/src/verifier/run_stage.rs#L10-L13).
  According to the comment, the few checks only reject malformed parameter files. We have not tested this.
- **Nobody outside the project has audited anything**, and nobody has tried for us to make a checking program accept a false proof. If
  somebody finds a way, every check with that program accepts it, and the mine pays for it.
- **Nobody can repair or stop the contracts**, also if there is a flaw in them.
- **A text without a proof stays a text without a proof.** HashProve cannot tell which model wrote it. Only whoever runs the model can make
  a proof, and we know of no AI service that gives its customers one yet. That includes ChatGPT and Claude.
- **Tried by 2026-12-19:** on Hedera's test network, everything that the tool can write there, in [a trial of 27
  steps](scripts/trial.mjs) with a copy of the contracts that has shorter days. On the main network, a seal from the website with HashPack.
- **Not tried by 2026-12-19:** sealing inside a real AI app, voting on the website with a real HashPack, the website in Firefox, on
  Windows and on every kind of phone, and a proof about a real batch of FlashProve 2.
- The example proofs use made-up weights.
- A withdrawal in the log does not reach back. A proof that was sealed or published before it still passes, and the words in
  brackets name the withdrawal and its date. A proof with a later date, or with none, fails.
- A withdrawal in the contract does reach back. After it, the contract settles nothing for this model, also not for older replies.
  Tasks that are settled stay settled.
- No key can change or delete a topic, a message or a contract of HashProve. But topics and contracts have an expiry date. Hedera
  [plans a rent](https://docs.hedera.com/evm/development/rent) for contracts, and later for topics. Today it charges none, and
  there is no date for topics. After that, a contract that nobody pays for would be removed. For a topic, the account that made it
  would pay.
- The contract gives the proof check 600,000 gas, and nobody can change this number. A finished check takes about 230,000 today. If
  Hedera ever asks much more for this work, the contract answers `CheckIncomplete` to every proof.
- A receipt shows its holder the size of the batch within a range, up to the next power of two. For a batch of 5 proofs, it shows 5
  to 8.
- The tool uses Hedera's public mirror node and the Hashio relay unless you choose others. Hedera calls
  [the first](https://docs.hedera.com/operators/mirror-node) "non-production", and says that
  [the second](https://docs.hedera.com/operators/json-rpc) is not intended for production traffic.
