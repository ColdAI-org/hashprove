# Seal a text

You can seal any text, such as an answer from ChatGPT or Claude. Later, anybody who has your receipt can check that exactly this
text existed at that time. The text itself stays on your computer.

A seal costs less than a tenth of a cent. The Hedera network takes it from your own account there, and the project takes nothing.
Checking a seal is free, and needs no account.

There are three ways, and their receipts are the same:

- **In the browser:** [hashprove.dev/seal](https://hashprove.dev/seal), with HashPack, a free wallet app for phones and for Chrome. That
  page also shows how to get HashPack. You need nothing from this page.
- **Inside Claude Code, Cursor or another AI app:** see [AI-APPS.md](AI-APPS.md).
- **On the command line:** this page.

Are you new to this? Try it on testnet first, where HBAR is free: use the commands on this page with `--network testnet`.

## What a seal shows

| A seal shows | A seal does not show |
|---|---|
| that exactly this text existed at that time | who wrote it, or which model |
| that nobody has changed it since, not even a comma | whether it is true |
| | that it was new: it can be older than its seal |
| | that it was the only answer. Somebody can seal ten and show you one |

So a seal is not a proof about a model. For that, the provider of the model has to make a FlashProve proof, and the
[README](../README.md) says how to check one. A receipt for a text and a receipt for a proof are different kinds, and neither passes
for the other.

A seal of a text earns no $ANTS, because anybody can make as many as they like.

## Make an account

You need Node.js 22.15 or later. `npx` comes with it, and fetches HashProve by itself:

```
npx hashprove account --network mainnet
```

1. It makes a key, in an encrypted file. Choose a password with at least 12 characters, for example six random words. You should see
   the path of the file, and your address, which starts with `0x`. Copy the file to a safe place, and keep the password somewhere
   else. Nobody can restore either of them.
2. It says how to pay in HBAR, the currency of Hedera, and waits. You can stop it with Ctrl-C and run the same command again later.
3. The first payment to your address opens the account, and gives it a number such as `0.0.12345`. You should see the number, your
   balance and how far it goes.

With `--keep-password`, it picks the password too and keeps it on your computer, so that you never have to type it. Then every
program that you run can spend what is in this account, so pay in only a little. AI apps need it this way.

### How to get HBAR

**On testnet** it is free: enter your address at [Hedera's faucet](https://portal.hedera.com/faucet).

**The first payment** has to go to an address that starts with `0x`. A wallet such as [HashPack](https://www.hashpack.app) can do
that, and it also sells HBAR by card. Many exchanges cannot: they take only numbers, so send the HBAR to your wallet first, and from
there to your address. Try 1 HBAR before you send more. The first payment costs the sender about 5 cents extra.

**Later, you can also pay by card directly.** Open `https://hashprove.dev/fund#0.0.12345`, with your own number at the end. It
leads to MoonPay, a company that sells HBAR:

- You can buy from about $20.
- By card, MoonPay takes 4.5%, or $3.99 to $4.50 for small amounts.

Before you pay, compare the number on the page with the one that the tool shows.

| For one dollar in HBAR you get about | |
|---|---|
| seals (`text seal`, `seal`) | 5,000. A seal for proofs can stand for a whole batch |
| mined proofs (`mine proof`) | 32 |

## Seal a text

**1.** Save the text in a file, for example `answer.txt`. It can have 100,000 bytes at most, about 100,000 letters in English.

**2.** Seal it:

```
npx hashprove text seal answer.txt --network mainnet
```

Type your password. The tool shows what it costs at most, and on mainnet you then have to type `mainnet`. After that, it takes some
seconds. You should see the name of your receipt, the start of your text, the time, a link to the seal on HashScan, and at the end a
line that starts with `SEALED`.

The first time, this also makes a log of your own on Hedera: a public list that only your key can write to. That costs about 2
cents, once. This computer remembers the log, so all your later seals go there too.

**3.** Keep the receipt, here `answer.txt.seal.json`. Nobody can check the seal without it, and nobody can make it again. It holds
the whole text, so it is as private as the text. To give it another name, add `--out FILE`.

## Check a seal

This is free, and needs no account:

```
npx hashprove text check answer.txt.seal.json
```

You should see the text, the time, and a line that starts with `UNCHANGED since`. A long text is cut after 300 characters here. To
compare a whole file with the sealed text, add it:

```
npx hashprove text check answer.txt.seal.json --text answer.txt
```

Every byte counts, also a blank or a line break at the end. If anything differs, the answer is `FAILED`.

You can also look at the seal itself. The receipt has a link, `hashscan`, to its page on [HashScan](https://hashscan.io), a website
that shows the ledger. You see its time, your account and the hash there. But HashScan does not know your text, so it cannot say
whether the text fits the hash. Only a check does that.

This takes only receipts for mainnet, Hedera's main network. Testnet is a network for tries, and it is reset from time to time.
After that, nobody can check its seals any more. To check one from there, add `--network testnet`.

## How it works

1. Your computer makes a fingerprint (a hash) of the text and a random number. Nobody can read the text from it, and nobody can test
   a guess, because only your receipt has the random number.
2. It writes one hash to your log, and your account pays for that. If an AI app seals several texts at the same moment, one hash
   stands for all of them.
3. Hedera gives the message its time. No key can change or delete it.
4. Your computer makes the receipt, and looks the message up on Hedera. Only if it fits your text do you see `SEALED`.

A check later asks only a mirror node, a server with a copy of Hedera's ledger. So everybody can do it, and nobody needs this
project's help. [SECURITY.md](../SECURITY.md#what-you-trust-for-a-text-seal) says what you trust. Everybody can see that your
account sealed something, when, and how often. Nobody can see what: [PRIVACY.md](../PRIVACY.md#text-seals-and-accounts).

### For people who write their own checker

A receipt is a JSON file. `hashprove` is `text-receipt-v1`, `network`, `topic` and `sequence` name the message, `text` is the text,
`salt` is the random number (32 bytes as hex), and `index` and `path` say where the text stands under the hash. `hashscan` is a link
for people, to the page of this one message. Receipts from version 0.1.0 have none. A check does not need it, but it refuses a link
that leads anywhere else.

1. The leaf is SHA-256 of `\0HashProve/text-v1\0` (each `\0` is one zero byte), then the 32 bytes of the salt, then the 32 bytes of
   SHA-256 of the text in UTF-8.
2. For each hash in `path`: make SHA-256 of one byte with the value 1, then the left hash, then the right one. The bits of `index`,
   beginning with the lowest, say where your own hash stands: 0 is left, 1 is right.
3. The result has to be the `root` in the message: `{"p":"hashprove","v":1,"op":"texts","root":"…"}`.

## If somebody else pays

A company can run a service that seals texts for its people, also from ChatGPT and Claude on the web: [SERVICE.md](SERVICE.md). Then
you need no account. Add `--service URL` in place of `--network`, or set `HASHPROVE_SERVICE` to the address. The service gets the
fingerprint, and not the text.
