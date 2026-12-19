# HashProve inside Claude Code, Cursor and other AI apps

You can seal a text right in your AI app, and check seals and proofs there. This works with every app that can start an MCP server
on your own computer, such as Claude Code, Cursor and Claude's desktop app.

A seal costs less than a tenth of a cent. The Hedera network takes it from your own account there, and the project takes nothing.
Checking is free, and needs no account.

We have tested this with the official test tools for MCP servers, on a stand-in network, and Claude Code 2.1.301 connects to it. The
[known limits](../SECURITY.md#known-limits) say what nobody has tried so far.

## Set it up

You need Node.js 22.15 or later. `npx` comes with it, and fetches HashProve by itself.

### 1. Make an account

```
npx hashprove account --network mainnet --keep-password
```

This makes a key on your computer, and picks a password for it. Then it says how to pay in HBAR, the currency of Hedera, and waits
until it arrives. [TEXTS.md](TEXTS.md#how-to-get-hbar) says where you get HBAR, also by card. One dollar is enough for more than
1,000 texts.

**Pay in only a little.** No app can type a password, so this one lies in a file next to the key. Every program that you run can
spend what is in this account. If the command says that the key has a password of your own, do what it tells you: it names the two
things that change.

If you only want to check seals and proofs, skip this step, and leave out `--network mainnet` below.

### 2. Add it to your app

**Claude Code:**

```
claude mcp add --scope user hashprove -- npx -y hashprove mcp --network mainnet
claude mcp list
```

You should see `hashprove` with `Connected`. `--scope user` adds it to all your projects. Without that, Claude Code knows it only in
the folder where you typed the command.

**Cursor:** put this into the file `.cursor/mcp.json` in your home folder. If the file exists already, add only the part
`hashprove`.

```json
{
  "mcpServers": {
    "hashprove": {
      "command": "npx",
      "args": ["-y", "hashprove", "mcp", "--network", "mainnet"]
    }
  }
}
```

**Claude's desktop app:** open **Settings**, then **Developer**, then **Edit Config**. Put the same into that file. Then quit the
app completely, and start it again.

**Other apps** need the same command, `npx`, with the same five arguments.

To try it for free, use `testnet` in place of `mainnet`, in both steps.

## Seal an answer

Ask in your own words, for example:

```
Seal your last answer with HashProve.
```

1. The app may ask whether it may use the tool. Say yes only if you want the seal, because nobody can take it back.
2. After some seconds, the answer says since when the text is sealed, and where your receipt is: in the folder `HashProve` in your
   home folder. The first seal takes longer, because it also makes a log of your own on Hedera, for about 2 cents.
3. Open the receipt, and read the text in it. The AI copied it for you, and exactly this copy is sealed.
4. Keep the receipt. Nobody can check the seal without it, and nobody can make it again. It holds the whole text, so it is as
   private as the text.

Some apps also show a panel with the title **Sealed on Hedera**, the time and the text.

A seal shows that exactly this text existed at that time. It does not show who or which model wrote it, or whether it is true.
[TEXTS.md](TEXTS.md#what-a-seal-shows) has the whole list.

**ChatGPT and Claude on the web** cannot start programs on your computer, so they cannot use your account. Copy the answer, and seal
it at [hashprove.dev/seal](https://hashprove.dev/seal) with HashPack, or [on the command line](TEXTS.md#seal-a-text). Or somebody runs a service for you, such as your company:
[SERVICE.md](SERVICE.md).

## Check a receipt

```
Check the receipt /path/to/answer.seal.json with HashProve.
```

| The tool answers | It means |
|---|---|
| `UNCHANGED` | Exactly the text in the receipt existed at the time that the answer names. |
| `FAILED` | This is not what was sealed. One other character is enough. |
| `NOTHING DECIDED` | There was no answer, for example because a server was down. The seal can still be good. Try again later. |

You can also paste the content of a receipt into the chat. But then the AI copies it into the tool, and it can make a mistake with a
long one, so that a good seal fails. With a file, nothing has to be copied.

This counts only receipts for mainnet, Hedera's main network. To check one for testnet, say so in your question. The answer then
says that it is testnet only: a network for tries, which is reset from time to time.

## Check a proof

The tools can also check proofs for AI replies. The [README](../README.md) explains what they are.

```
Check the HashProve proof 0.0.5000/7. I expect the model 0.0.5000/2. I have this number from the company that makes the model.
```

Say which model you expect, and where you have it from. If it came from whoever sent you the proof, the answer is
`NOTHING DECIDED`, because anybody can make a valid proof with a program of their own.

If your provider gave you a receipt instead of a number, name its file, as with the receipt of a text. The tools can compare a whole
proof with your own request and the provider's file for your reply, too ([how](FLASHPROVE2.md)).

## What it can do, and who sees your text

| Tool | What it does | Does it change anything? |
|---|---|---|
| `seal_text` | seals one text with 100,000 bytes at most, from your own account. It is there only with `--network` | yes: it adds a seal that nobody can take back, and your account pays |
| `check_text` | checks the receipt of a sealed text | no |
| `check_proof` | checks a proof for an AI reply against a model that you name | no |
| `audit_log` | reads a provider's log from its first message | no |
| `inspect_proof` | shows what a proof says about itself, without checking it | no |

**What it can spend.** It writes to Hedera once every 10 seconds at most, however many texts it seals. So an AI that runs wild
spends $2.60 a day on usual days and $6.92 at Hedera's list price, and never more than is in the account. It has no tool that sends
money to anybody.

**Who sees what.** The company behind the AI sees the text, as in every chat. Everybody can see one hash, its time and your account,
for ever. This project sees nothing. [PRIVACY.md](../PRIVACY.md) has the rest.

Do not seal passwords, account or ID numbers, health data or whole chats. The tools tell the AI the same.

## If something goes wrong

| What you see | What to do |
|---|---|
| The app cannot connect | Run the command from step 2 yourself, beginning with `node`. It should wait and print nothing. If the app does not find `node`, put the path that `which node` shows in its place. |
| The AI does not use the tools | Name them: `Use HashProve to ...` |
| It has no tool for sealing | `--network mainnet` is missing at the end of the command. |
| `NOT SEALED`, and the answer names a command | Run this command in a terminal. Your computer has no key yet, or your account has too little HBAR, and the command says what to do. Until HashProve is on npm, stay in the project folder and write `node src/cli.js` in place of `npx hashprove`. |
| `NOT SEALED` without such a command | You have no receipt, so the text counts as not sealed. Ask again. |
| `NOT CONFIRMED YET` | Hedera does not show the seal yet. Check the receipt again in a minute. |
| `NOTHING DECIDED`, because something is `not whole` | The AI lost or added a character while it copied. Name the file in place of its content. |
| `TESTNET ONLY` | The seal or proof is on the network for tries. It shows nothing about mainnet. |
