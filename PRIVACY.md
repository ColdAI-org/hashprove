# Privacy

No key can change or delete a message on the ledger. So HashProve publishes as little as it can. `seal` and `text seal` put one hash
on the ledger and nothing else. `publish`, `inscribe` and `settle` make a proof public for ever, and refuse to run without
`--public`.

Testnet is as public as mainnet. It is reset from time to time, but other people can keep copies. Do not use real prompts there.

## Who can see what

"Servers" are the mirror node (a server with a copy of the ledger) and, for contracts, the JSON-RPC relay (a server that passes
calls on to Hedera). They see your IP address and what you ask for.

| Command | Everybody can see, for ever | The servers that you ask can see |
|---|---|---|
| `check` of a file, with `--commitment` and `--program` | nothing | nothing: it uses no network |
| `inspect` | nothing | nothing: it uses no network |
| `check` with `--model`, or of a receipt | nothing | which topic you read. The tool reads the whole log, so they cannot see which message you need. They do not get the receipt. |
| `check` of a public record or a certificate | nothing | which topic or NFT you read |
| `audit`, `recover` | nothing | which topic you read |
| `contract` | nothing | which contract you compare |
| `text seal` | one 32-byte hash. The first one also makes a log with your public key | your account, what you send, and which message you look up ([more](#text-seals-and-accounts)) |
| `text check` | nothing | which message you look up. They do not get the text or the receipt |
| `account` | your address, the number of the account and its balance | which address you ask about |
| `topic` | a new log with your public key | your account and what you send |
| `model` | the name, the commitment, the program key and the link that you give | the same |
| `seal` | one 32-byte hash | the same |
| `publish` | the whole bundle | the same |
| `inscribe` | the whole bundle, the name and the picture. With `--reveal-request` and `--reveal-reply`, also the prompt and the reply | the same |
| `deploy` | the code of three contracts | the same |
| `register` | the commitment, the program key, the verdicts that count and the link | the same |
| `settle` | the whole bundle, the model ID, the task ID and the result | the same |
| `revoke` | which model you withdraw, and your reason | the same |
| `mine open`, `mine proof` | the whole bundle, your account, and the account that gets the reward | the same |
| `mine claim`, `mine vote`, `mine unlock` | your account, the amount, and how you vote | the same |
| `mine status` | nothing | which account you ask about |

Every command that writes also shows everybody the account that paid, and the time. Only commands that make a proof public ask for
`--public`. `topic`, `model`, `seal`, `deploy`, `register` and `revoke` write what this table says without it.

## What a seal hides

A seal is one hash for a batch of proofs. Each proof is first mixed with its own random 32-byte number (a salt). Then the batch is
filled up with random numbers to a power of two (1, 2, 4, 8 and so on). So nobody can read from the seal:

- which model, which checking program or which verdict it is about
- the prompt and the reply, or how long they are
- how many proofs it stands for.

Nobody can test a guess against the seal without the salt, and the salt is only in the receipt.

## What a seal cannot hide

- **That you sealed something, when, and from which account.** Many seals together show how busy you are.
- **Which model, if your log names only one.** The seal does not say it, but the log does.
- **Anything from the person who holds the receipt.** A receipt contains the whole bundle. Its holder can see all that a public
  proof gives away, and can publish it. The receipt also shows its place in the batch, and the size of the batch within a range,
  up to the next power of two. For a batch of 5 proofs, it shows 5 to 8. It does not show the other proofs.

## What a public proof gives away

- the model's commitment, the program key and the verdict
- with FlashProve 0.16, **how long the prompt and the reply are**, counted in tokens (pieces of words)
- with FlashProve 2, a hash of the whole batch. Whoever has the batch's proof file can recognise it by that hash. The lengths do not
  show, and neither does the number of replies behind the proof
- the account that paid, and the time.

The lengths are there because a bundle of version 0.16 holds a hash of one short line. Most of this line is known, and a computer
can try the rest. We recovered the lengths from an example proof in 1.19 seconds (2026-12-19). The proof in `fixtures/full-size`
checks 1,001 tokens of reply after a prompt of 24 tokens.

A public proof does not show the prompt, the reply or the weights. With version 0.16, it holds one hash over the prompt, the reply,
the model's public files and the FlashProve proof file together. To test a guess of the prompt against this hash, somebody also
needs the FlashProve proof file. This is one more reason to keep that file private. With FlashProve 2, the hash over the replies
contains random numbers that only the provider and each customer know. So nobody else can test a guess.

`inscribe` with `--reveal-request` and `--reveal-reply` is different. It puts the prompt and the reply on the ledger, readable for
everybody. (`check` has `--request` and `--reply`. These two stay on your computer.)

## Who always sees the prompt and the reply

HashProve does not hide the text from these people:

- **The operator of the model.** The model runs on their computers.
- **Whoever makes the FlashProve proof and the SP1 proof.** Both steps need the text. If you rent GPUs or use a proving service,
  the company behind them may be able to read it. Succinct offers
  [private proving](https://docs.succinct.xyz/docs/sp1/prover-network/private-proving), in a private beta on 2026-12-19.
- **Whoever gets a proof file of FlashProve 0.16 (4 to 19 MB).** With it and the model's public files, anybody can test any guess of
  the prompt and the reply. It can also show the last token openly. FlashProve's authors call the file
  [as sensitive as its request](https://github.com/anthropics/FlashProve/blob/v0.16.0/docs/what-is-not-hidden.md).
- **Whoever gets the proofs that SP1 makes along the way.** Only the final Groth16 proof may leave the machine.
  [Single STARK proofs do not hide their input](https://docs.succinct.xyz/docs/sp1/security/security-model).

## Text seals and accounts

**A text seal.** [docs/TEXTS.md](docs/TEXTS.md) explains it.

| Who | What they can see |
|---|---|
| Everybody, for ever | one hash, its time, and your account. Nobody can read a text from it or test a guess |
| Whoever has your receipt | the whole text, and the time. If an app sealed several texts at once, the receipt also shows within a range how many |
| The company behind an AI app in which you seal | the text, as in every chat |
| WalletConnect, if you seal on the website with HashPack | your IP address, the time, and the ID of each transaction, which contains the number of your account. It passes encrypted messages on, and cannot read them |
| HashPack, if you seal on the website with it | the hash and your account, but not the text |
| HashScan, if somebody opens the link in a receipt | the IP address of whoever opens it, and which seal. It is a website of another company, Hashgraph, that shows the ledger |
| This project | nothing |

Everybody can see when and how often your account sealed something, but never what.

**Your account.** Its address, its number, its balance and all its payments are public for ever. Your name is not there. But whoever
knows that the account is yours can see all that it does. The first payment also shows where it came from, for example from your
wallet. If you buy HBAR by card, MoonPay learns what you enter there, and the number of your account.

**A service** that somebody runs for other people ([docs/SERVICE.md](docs/SERVICE.md)). This project runs none. With one, everybody
sees the service's account, and not yours.

- On the command line, the service gets a fingerprint of your text and your IP address. It does not get the text.
- From ChatGPT and Claude on the web, it gets the text itself, because the chat sends it there.
- The program keeps all of that in memory only. But whoever runs it, or hosts it, can change that. If nobody else may see a text,
  seal it from your own account on the command line.

**A payment to a service**, with the standard x402. The payer, the amount, the receiver and the time are public for ever. The text
and its fingerprint are not in the payment. The payment processor sees who pays, how much and to whom. The service sees which
fingerprint was paid from which account.

## What is permanent

No key can change or delete a topic, a message or a contract that HashProve writes to Hedera: not the provider's, not the client's,
not ours. Topics and contracts do have an expiry date ([known limits](SECURITY.md#known-limits)). But everybody can keep a copy of
what was public once. So treat all of it as public for ever.

- `revoke` deletes nothing. It adds a message which says that the model is withdrawn.
- Names, links, reasons and pictures stay too. Do not put personal data into them.
- An NFT is different. The holder of its collection's key can destroy it (burn it), but the certificate behind it still stays.
- Encrypting a text before you publish it is not enough. It stays public for ever, and one leaked key opens it.

## What a provider should do

1. Use `seal`. Use `publish`, `inscribe` or `settle` only when the client has agreed to it.
2. Seal at fixed times, for example once a day. Then the time of a seal says little about one reply.
3. Send each receipt to its own client, over a private channel, and to nobody else. Keep the folder `receipts/` out of
   repositories, shared folders and public backups.
4. Treat FlashProve's request file, token file and proof file like the prompt itself.
5. Make the proofs on computers that you control.
6. Check each FlashProve proof with FlashProve's own verifier before anything leaves your computer. A proof that fails can show
   values that should stay hidden ([FlashProve, what a provider must do, point
   6](https://github.com/anthropics/FlashProve/blob/v0.16.0/docs/limits.md#the-conditions)).
7. Know that the model's public files show its layers and sizes. Clients need these files to tie a proof to their text.
8. Use one account for HashProve and nothing else. Everybody can see all transactions of an account.
9. Tell your clients what will be public, before they send a prompt.

## What a client can do

- Keep the receipt private, and keep a copy. Without it, you cannot show that your proof or your text was sealed.
- To check a proof without telling any server, ask the provider for the bundle file. Then use `check` with `--commitment` and
  `--program`. This does not look for a withdrawal of the model, and the answer says so.
- Use a mirror node that you trust: `--mirror URL`.
