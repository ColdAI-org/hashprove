# Going to mainnet

This page is for the person who puts HashProve on Hedera's main network. No key can change or delete what you write there. So do the trial
on testnet first, where HBAR is free.

Do you run a model, and want to seal its proofs? Then you need only Part 1, Part 2 and steps 1 to 5 of Part 3, and after that the same on
mainnet. Where this page says `node src/cli.js`, you can write `npx hashprove`.

$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, $ANT.

## The short way

All of this happens in the project folder. You need Node.js 22.15 or later and [Foundry](https://getfoundry.sh). Run `npm install` once.

**1. The trial.** One command does everything that HashProve can write, for real, on testnet:

```
node scripts/trial.mjs
```

It makes a key for testnet, shows its address, and waits until you have got free HBAR for it at
[Hedera's faucet](https://portal.hedera.com/faucet). Sign in there first: without an account it gives 10 HBAR a day, and the trial needs 95.
After that, it needs nothing from you for about 20 minutes. At the end you should see `ALL 27 STEPS WORK`. If it stops, run the same
command again: it goes on where it stopped. If it stops at the same step again, find out why before you go on.

The trial works with a copy of the contracts in which a day lasts 40 seconds and the example proofs count. So it also tries a reward, a
vote of 14 days and its end. [The script](../scripts/trial.mjs) has every difference.

**2. The launch.** Read [Part 5](#part-5-the-ants-contract-last-of-all) first, because nobody can change the terms afterwards. Put in your
first day, and the account that gets the commissions:

```
node scripts/launch.mjs --start 2027-02-01 --commission-to 0.0.WALLET
```

It does these things, one after the other:

- It makes a key called `hashprove-project`, with a long password that you choose. Copy the file that it names to two safe places, and
  keep the password somewhere else. The account of this key can also propose and drop checking programs. To name another account for
  that, add `--proposer 0.0.…`.
- It waits until you have sent HBAR to that account. 120 HBAR are enough (about $6, and most of it stays there).
- It deploys HashProve's three contracts, and launches the $ANTS contract with both versions of FlashProve. Before each of the two, it
  shows the price, and asks for your password and for the word `mainnet`.
- It compares everything on Hedera with this package. You should see `SAME CODE`, then `GENUINE`, and at the end `LIVE on mainnet`.

If it stops, run the same command again. It goes on where it stopped.

**3. Allow the token** in the wallet of the account that gets the commissions. The launch shows its number at the end. Until you do, the
0.01% of the ANTS for this account waits in the mine.

**4. Check it on another computer too.** The last lines must say `SAME CODE` and `GENUINE`:

```
node src/cli.js contract --network mainnet
node src/cli.js mine status --network mainnet
```

**5. Publish.** The launch has written the addresses into `deployments/mainnet.json`. The npm package and the website take them from there.
So publish the package now (`npm login`, then `npm publish`), then the code, and then [the website](../site/README.md).

The rest of this page does the same one step at a time, with what you should see. It also has the steps of a provider.

## Before mainnet

HashProve starts without an outside audit. After the deployment, nobody can repair or stop the contracts. The website and
[SECURITY.md](../SECURITY.md#known-limits) say so, with the other known limits. Keep both lists true: take out what is solved, and add
what you find.

Decide three things:

- **Who holds the key**, and who can use the backup if that person cannot.
- **Which name and which link go into a model record.** Both are public, and no key can change or delete them.
- **Which verdicts count in the contract.** This page uses the default: only `YES`.

Four things make it safer, and none of them has to wait for the others:

- **Build the checking programs again on another computer.** Our own for FlashProve 2 came out the same twice, in two folders on one Mac.
  [Its page](../programs/flashprove2/README.md) has the commands and the SHA-256 that should come out. We have not rebuilt
  trustless-ai's three programs, and they write that
  [a rebuild may give other bytes](https://github.com/trustless-ai/flashprove-onchain-verifier/releases/tag/v1.0.1).
- **Keep the file `programs/flashprove2/out/hashprove-flashprove2` in the project.** Proofs for its key can be made only with exactly this
  file.
- **Get an audit from somebody outside the project.** It should cover `contracts/`, the checking programs and the code in `src/`.
- **Choose servers for real use.** Hedera calls its own public mirror node
  ["non-production"](https://docs.hedera.com/operators/mirror-node), and says that the Hashio relay is
  [not intended for production traffic](https://docs.hedera.com/operators/json-rpc). Both pages name companies that offer such
  servers. Set others with `export HASHPROVE_MIRROR=https://…` and `export HASHPROVE_RPC=https://…`. They must be servers for the
  network that you use: testnet in Part 3, mainnet in Part 4.

## What it costs

These are the tool's own estimates for mainnet on 2026-12-19, with HBAR at $0.047. The tool shows both numbers before it sends
anything, and it signs nothing that could cost more than the second one. They are Hedera's network fees. The project takes a
commission only on a mined proof. The tool rounds up, so it can show a little more than this table.

| Step | About | At most |
|---|---|---|
| `topic` | $0.02 | $0.10 |
| `model`, `seal`, `publish`, or `revoke` in the log | $0.0008 each | $0.01 each |
| `deploy` | $0.30 | $0.51 |
| `register` | $0.0085 | $0.02 |
| `settle` | $0.03 | $0.22 |
| `revoke` in the contract | $0.0051 | $0.01 |
| `inscribe` without an NFT | $0.04 | $0.23 |
| `inscribe` with an NFT, in a new collection | $1.06 | $2.83 |
| `inscribe` with an NFT, in a collection that you have | $0.06 | $0.33 |
| `mine launch` | $1.70 | $4.00 |
| `mine open`, once for each model | $0.05 | $0.22 |
| `mine proof` | $0.03, plus $0.001 for the project. $0.05 in all for a model's first proof if you did not open the model | $0.22 |
| `mine claim` | under $0.01, and $0.06 more the first time, if your account has to allow the token | the tool shows it |

The run on this page (topic, model, seal, deploy, register, settle) comes to about $0.36, and to $0.74 at most. Have 50 HBAR in the
account (about $2.35), or 100 HBAR if you also want certificates with NFTs. A seal really costs less than the tool says: about
$0.0002. A claim costs less than the tool says, too.

You pay for the launch once. After that, all others pay for their own seals, proofs and votes, from their own accounts. Hedera may
charge rent for contracts one day, but it does not today ([known limits](../SECURITY.md#known-limits)).

## How to use this page

- Paste one line at a time, and read the answer before you paste the next one.
- A line such as `TOPIC=0.0.5000` puts a value into the memory of the terminal, for the commands after it. `0.0.5000` is an example:
  put in your own number. When you close the window, all values are gone and you have to set them again.
- Stay in the project folder all the time. The tool writes the folders `receipts` and `deployments` into the folder where you are.

You need Node.js 22.15 or later and [Foundry](https://getfoundry.sh) (these steps were written with version 1.5.1):

```
node --version
cast --version
npm install
npm test
forge test
```

All tests must pass. `npm test` takes a few minutes.

## Part 1: make a key for testnet

The key signs everything. It is kept in an encrypted file, and only your password opens it. Never put a key or a password into a
command, a text file, an environment variable or a chat. HashProve has no option for a plain key. It cannot use a hardware wallet.

**1.** See which names are already taken:

```
mkdir -p ~/.foundry/keystores
ls ~/.foundry/keystores
```

**2.** Make a long password, for example six random words, and save it in your password manager. The file does not slow a thief down
much, so the password has to be long. Then make the key:

```
[ -e ~/.foundry/keystores/hashprove-testnet ] && echo "this name is taken: choose another" || cast wallet new ~/.foundry/keystores hashprove-testnet
```

It asks for the password one time, and does not show what you type. Paste the password from your password manager. You should see
`Created new encrypted keystore file` and an address that starts with `0x`.

Use this line exactly as it is. `cast wallet new` without a folder prints the plain key on the screen. With a name that exists, it
writes over the old key and does not ask.

**3.** Protect the file, and test the password before any money goes to this key:

```
chmod 600 ~/.foundry/keystores/hashprove-testnet
cast wallet address --account hashprove-testnet
```

You should see the same address again. If not, do not send money there. Make another key with another name.

**4.** Keep the address for the next commands. An address is not a secret.

```
ADDRESS=0x…
```

## Part 2: get HBAR for testnet

**1.** Open [Hedera's page about the faucet](https://docs.hedera.com/learn/getting-started/testnet-faucet) and follow the link to
it. Sign in, and enter your address. You can get 100 HBAR for testnet in 24 hours, or 10 without signing in. This also makes your account.

**2.** See that it arrived:

```
cast balance $ADDRESS --ether --rpc-url https://testnet.hashio.io/api
```

You should see `100.000000000000000000`. If you see `0.000000000000000000`, wait a minute and try again.

The account is not complete until it signs its first transaction
([Hedera's explanation](https://docs.hedera.com/learn/core-concepts/accounts/auto-account-creation)). Step 1 below does that.
In our own trial this worked. If step 1 fails, stop and keep the message.

## Part 3: the whole run on testnet

This run uses an example proof from this package. Set the values first:

```
NET=testnet
ACCOUNT=hashprove-testnet
PROGRAM=trustless-ai-1.1.1
COMMITMENT=0x79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183
BUNDLE=fixtures/small-1.1.1/bundle.bin
```

Every command with `--account` asks for the password. Then it shows the network, the price and the account that pays.

**1. Make the log.**

```
node src/cli.js topic --network $NET --account $ACCOUNT
```

You should see `topic 0.0.5000` with your own number, and a link to HashScan, a website that shows the ledger. Keep the number:

```
TOPIC=0.0.5000
```

**2. Record the model.**

```
node src/cli.js model --network $NET --account $ACCOUNT --topic $TOPIC --name "Test model" --commitment $COMMITMENT --program $PROGRAM
```

You should see `record 0.0.5000/1`. Keep it:

```
MODEL=0.0.5000/1
```

**3. Seal a proof.**

```
node src/cli.js seal $BUNDLE --network $NET --account $ACCOUNT --topic $TOPIC --program $PROGRAM
```

You should see `seal 0.0.5000/2` and the path of a receipt. The receipt is private. Keep its path:

```
RECEIPT=receipts/….receipt.json
```

**4. Check the receipt**, as a client would. This needs no key.

```
node src/cli.js check $RECEIPT --network $NET --model $MODEL
```

You should see a line `sealed` with the time and your topic, and at the end a line that starts with `PASSED`. The words in brackets
name what was not checked, for example `not tied to a prompt and reply`, and that this is `testnet only`.

**5. Read the whole log.**

```
node src/cli.js audit $TOPIC --network $NET
```

You should see `nobody can edit or delete it`, `only its key holder`, your model, and at the end `UNBROKEN from message 1 to 2, as
shown by` the mirror node. It adds that this one could hide newer messages, and how to ask a second one.

**6. Deploy the contracts.** The tool sends three transactions, one after the other.

```
node src/cli.js deploy --network $NET --account $ACCOUNT
```

You should see one address each for `SP1Verifier`, `FlashProveZKVerifier` and `HashProve`, and at the end
`SAME CODE: all three match this package, nobody can delete them, and they judge a real proof correctly`.
The addresses are also in the file `deployments/testnet.json`. Keep the address of `HashProve`. Copy
it as it is, with its capital letters:

```
CONTRACT=0x…
```

**7. Check the contracts again, without a key.**

```
node src/cli.js contract $CONTRACT --network $NET
```

You should see `SAME CODE` again. This compares the code that runs, and the code that created the contracts, with this package.
`register` and `settle` make the same check before they sign anything.

**8. Register the model with the contract.**

```
node src/cli.js register --network $NET --account $ACCOUNT --contract $CONTRACT --commitment $COMMITMENT --program $PROGRAM
```

You should see `model 0x…` with 64 digits. This is the model ID. Keep it:

```
MODEL_ID=0x…
```

**9. Settle a proof.** This makes the proof public for ever. Choose the number of the task yourself, so that you can look it up
later:

```
TASK=0x$(openssl rand -hex 32)
echo $TASK
node src/cli.js settle $BUNDLE --network $NET --account $ACCOUNT --contract $CONTRACT --model-id $MODEL_ID --task $TASK --public
```

You should see `SETTLED in 0x…` and the gas that it used. On a local chain it was about 336,000.

**10. Try the withdrawal. Only on testnet.** On mainnet you cannot try it, because it is final. A withdrawal counts only from the
account that made the record.

```
node src/cli.js revoke $MODEL --network $NET --account $ACCOUNT --reason "test"
```

A withdrawal does not reach back. Your receipt is older than the withdrawal, so its check still ends with `PASSED`. But the words in
brackets must now name the withdrawal and its date:

```
node src/cli.js check $RECEIPT --network $NET --model $MODEL
```

The bundle alone has no date. So its check must now say `FAILED: its provider withdrew the model`:

```
node src/cli.js check $BUNDLE --network $NET --model $MODEL
```

Then withdraw the model from the contract. You should see `withdrawn 0x…`:

```
node src/cli.js revoke $MODEL_ID --network $NET --account $ACCOUNT --contract $CONTRACT --reason "test"
```

If you want to use `publish` or `inscribe` on mainnet, try them on testnet too:

```
node src/cli.js publish $BUNDLE --network $NET --account $ACCOUNT --topic $TOPIC --program $PROGRAM --public
```

```
node src/cli.js inscribe $BUNDLE --network $NET --account $ACCOUNT --program $PROGRAM --public --new-collection "Test proofs"
```

`--new-collection` makes a new collection every time, for about $1. For the next certificate, use `--collection` with the number
of the first one.

Testnet is [reset from time to time](https://docs.hedera.com/networks/testnet). Your account, your log and your contracts are gone
after that.

## Part 4: the same on mainnet

Start when the run on testnet gave no surprise.

**1.** Open a new terminal window in the project folder. Then no value from testnet is left over.

**2.** Make a new key. Do not use the one from testnet. Follow Part 1 again, and write `hashprove-mainnet` in place of
`hashprove-testnet` in every command.

**3.** Copy the file `~/.foundry/keystores/hashprove-mainnet` to two safe places. Keep the password somewhere else. Test one copy
before any money goes to this key:

```
cast wallet address --keystore /path/to/the/copy/hashprove-mainnet
```

You should see the same address.

**4.** Send HBAR to the address. The first payment to a new `0x` address also makes the account. Make sure that your wallet or
exchange can send to such an address on Hedera. Send 1 HBAR first, and see that it arrived. Then send the rest.

```
cast balance $ADDRESS --ether --rpc-url https://mainnet.hashio.io/api
```

**5.** Set the values. Use your own program key, commitment and proof. If you chose your own servers, set them again too, with the
two `export` lines from "Before mainnet":

```
NET=mainnet
ACCOUNT=hashprove-mainnet
PROGRAM=0x…
COMMITMENT=0x…
BUNDLE=path/to/your/bundle.bin
```

Look at them once more, and check the proof. It must say `PASSED`:

```
echo $NET $ACCOUNT $PROGRAM $COMMITMENT $BUNDLE
node src/cli.js check $BUNDLE --commitment $COMMITMENT --program $PROGRAM
```

**6.** Do steps 1 to 9 of Part 3 again. Do not do step 10. These things are different:

- Each command that signs stops after the price, and asks: `This is real money. Type "mainnet" to go on:`. Read the line above it
  first: the network, the price and the account. Any other answer stops the command, and nothing is sent.
- Never add `--yes`. It takes away this question.
- In step 2, use the real name of the model. Add the link to its public files with `--uri https://…`.
- In step 4, the words `testnet only` are gone.
- In step 6, the file is `deployments/mainnet.json`.
- In step 9, use a proof that may be public. With FlashProve 0.16, it shows for ever how long its prompt and reply are.

**7.** Ask somebody else to check the result on another computer, with this package and a second mirror node:

```
node src/cli.js audit 0.0.YOUR-TOPIC
node src/cli.js audit 0.0.YOUR-TOPIC --mirror https://SECOND-MIRROR-NODE
node src/cli.js contract 0xYOUR-CONTRACT
node src/cli.js contract 0xYOUR-CONTRACT --mirror https://SECOND-MIRROR-NODE
```

Both runs of `audit` must show the same messages, and the same running hash in the line `end`. Both runs of `contract` must say
`SAME CODE`.

**8.** Publish these numbers on a page that you control: the program key with its file and SHA-256, the topic, the number of the
model record, the address of the contract and the model ID. Clients have to get them from you, and not from whoever sends them a
proof. The website takes the address of the contract from `deployments/mainnet.json` when you build it again.

**9.** Keep some HBAR in this account. You need it to withdraw a model. Hedera also plans a rent for topics, without a date yet, and
this account would pay it ([known limits](../SECURITY.md#known-limits)).

## Part 5: the $ANTS contract, last of all

$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, $ANT.

This contract is called the mine. [ANTS.md](ANTS.md) has its rules. Read that page first.

The mine starts with the programs that you name at the launch, and a further one takes a vote and at least 91 days. So name one for each
version of FlashProve. Two are also safer than one: if one turns out broken, the account that proposes can drop it at once, but it can
never drop the last one that counts.

The contracts of Part 4 have to go first: the mine is created with the address of your `HashProve` contract, and it keeps to that one for
good.

### Decide four things

Nobody can change them after the launch, and you cannot launch a second mine with the same token. Nobody can stop the mine either.
If the last program on its list turns out broken, it pays for false proofs until $ANTS holders accept a better one.

- **The first day.** It starts at midnight UTC. On mainnet, it must be 7 to 90 days after the launch, so that everybody can read the
  rules first.
- **The account that gets the commissions.** It must exist and hold a little HBAR: the mine refuses an empty one. Send it 1 HBAR and
  a part of that back. This shows that you have its key. Use one whose key you will still have in ten years, such as one on a
  hardware wallet. If you lose the key, the commissions are lost too. The account also gets 0.01% of all ANTS that proofs earn. For
  these, it has to allow the token in its wallet, once the token exists. Until then, they wait in the mine.
- **The account that proposes programs and drops broken ones.** The contract remembers the account, and not its key. So you can start
  with your own account, and later give that account a new key on Hedera, for example one that needs several people. This tool signs with
  one key only. So after that, send `propose` and `drop` from a wallet, to the contract that `mine status` shows as the votes. With
  `--proposer nobody`, the list of programs can never change, and nobody can drop a broken one.
- **The programs.** Name both, and look at the keys once more.

The name, the symbol and the maximum can never change either.

### The launch

Do all of this on testnet first. There, the first day can be today.

**1.** Set the values. Both programs must be in `src/programs.json`:

```
START=2027-02-01
WALLET=0.0.…
PROPOSER=0.0.…
PROGRAM_016=…
PROGRAM_2=…
```

**2.** Launch:

```
node src/cli.js mine launch --start $START --program $PROGRAM_016 --program $PROGRAM_2 --commission-to $WALLET --proposer $PROPOSER --network $NET --account $ACCOUNT
```

The tool first shows `The terms, and nobody can change them afterwards:` and then every term in a line of its own. Compare each with
what you decided. After that come the price and the question. At the end you should see the mine, the token and `LAUNCHED`.

If the command breaks off, run the same command again. It goes on where it stopped. If it says that a mine with other terms exists,
stop: one was launched already.

**3.** Check it. Do this on another computer too:

```
node src/cli.js mine status --network $NET
```

The last line must begin with `GENUINE`. Then publish the address of the mine and the number of the token, such as `0.0.12345`, on
your website. Anybody can make another token with the same name, so people need the number.

**4.** Open your own models now, before you hand out a proof of them. Whoever shows a model's first proof decides which account its
proofs pay. The two example proofs of this package earn nothing, because everybody has them:

```
node src/cli.js mine open $BUNDLE --public --network $NET --account $ACCOUNT
```

You should see `OPENED`. From the first day on, mine a proof:

```
node src/cli.js mine proof $BUNDLE --public --network $NET --account $ACCOUNT
```

You should see `MINED`. After midnight UTC, collect the reward. You should see `CLAIMED`:

```
node src/cli.js mine claim --network $NET --account $ACCOUNT
```

**5.** On testnet, try a vote as well. Propose a program that is not on the list yet, and vote with the ANTS that you have mined:

```
node src/cli.js mine propose $PROGRAM_3 --about https://… --network $NET --account $ACCOUNT
```

```
node src/cli.js mine vote yes all --network $NET --account $ACCOUNT
```

A vote takes 14 days on testnet too, and you can say yes only in the first 12. After the 14 days, count it, and get your ANTS back:

```
node src/cli.js mine close --network $NET --account $ACCOUNT
```

```
node src/cli.js mine unlock --network $NET --account $ACCOUNT
```

**6.** Anybody can send the commissions to the account that you chose: the HBAR beyond the first 5, and its part of the ANTS.

```
node src/cli.js mine collect --network $NET --account $ACCOUNT
```

## If a step breaks off

Do not repeat a command before you know what happened to the first one.

| What you see | What to do |
|---|---|
| `the password does not open this keystore` | Nothing was sent. Try again. |
| `has no account for 0x…: send it some HBAR first` | Nothing was sent. The HBAR has not arrived, or `NET` names the wrong network. |
| `mine launch`: `holds no HBAR yet, and a new mine takes no empty account` | Nothing was sent. Send 1 HBAR to that account, wait a minute, then run the command again. |
| `a bug in hashprove, please report it` | A part of the work may be done. Find the row for your command below before you repeat it. |
| `did not take the …`, with a status in capital letters | The network refused it, and nothing was written. The status says why. `INSUFFICIENT_PAYER_BALANCE` means too little HBAR. Put that right, then run the command again. |
| `has too little HBAR for this: send it … HBAR more` | Nothing was sent. Pay in what it says, then run the command again. |
| `topic`: `gave no clear answer … Look up transaction …` | Look it up (A below). `SUCCESS`: the topic is there, and its number is `entity_id`. `Not found`: run `topic` again. |
| `model`, `publish` or `revoke` for the log: `gave no clear answer`, or `the mirror node does not show it yet` | Wait five minutes, then run `audit`. If the record is there, use its number. If not, run the command again. |
| `seal`: the same, with `run hashprove recover on them` | Keep the receipts: they cannot be made again. Wait five minutes, then run `recover` (B below). |
| `deploy`: `is not the code of this package`, or `was created by other code` | The file in `deployments` names a contract from another version of this package. Give the file another name, then run `deploy` again. You pay for a new deployment. |
| `deploy`: any other end than `SAME CODE` | Run the same command again, in the same folder. It reads `deployments/testnet.json` or `deployments/mainnet.json`, and goes on where it stopped. It writes down every signed transaction before it sends it. If an answer got lost, it sends the same transaction again, so you do not pay twice. |
| `deploy`: `is not settled yet: try again in a minute`, for more than ten minutes | Look up the transaction (A below). If it is not found, it got lost, or the network's price has risen by more than 20% since it was signed. Remove it from the file (C below) and run `deploy` again. |
| `register` or `settle`: `is not a HashProve contract`, `is not the code of this package` or `was created by other code` | Nothing was sent. `CONTRACT` is not your contract, `NET` names another network, or the package has changed since `deploy`. Compare the address with the file in `deployments`. |
| `register` stopped after the price | Run the same command again. `is registered already` means that the first one worked, and the line names the ID. Without your key, look it up (D below). |
| `settle` stopped after the price | Look up the task (E below). If it is settled, all is well. If not, run the same command again, with the same task. |
| `settle`: `ProofAlreadySettled` | Your account has settled this proof before, for another task. |
| `revoke` for the contract stopped after the price | Run the same command again. `AlreadyRevoked` means that the first one worked. |
| `inscribe` stopped | Run the same command again, in the same folder. It goes on with what is missing. If the message names a collection, use `--collection` with its number in place of `--new-collection`. |

**A. Look up a transaction.** For a number such as `0.0.1001@1797622510.473089160`:

```
ID=0.0.1001@1797622510.473089160
curl -s "https://$NET.mirrornode.hedera.com/api/v1/transactions/$(echo $ID | sed -E 's/@([0-9]+)\./-\1-/')"
```

Look for `"result":"SUCCESS"`. A transaction is valid for
[180 seconds at most](https://docs.hedera.com/learn/core-concepts/transactions/properties). If it is still `Not found` after five
minutes, it will never arrive. For a number that starts with `0x`, you should see `1 (success)` from this command:

```
cast receipt 0x… status --async --rpc-url https://$NET.hashio.io/api
```

**B. Finish the receipts of a seal.** This needs no key:

```
for f in receipts/*.receipt.json; do node src/cli.js recover $f; done
```

`sealed … message 2 of 0.0.5000` means that the receipt is complete. If it says `its seal is not on …`, look up the transaction that
`seal` named. Seal the proof again only if that transaction is not found.

**C. Remove a lost contract from the file.** For example `HashProve` on testnet:

```
node -e 'const [f, name] = process.argv.slice(1), d = JSON.parse(fs.readFileSync(f)); delete d.contracts[name]; fs.writeFileSync(f, JSON.stringify(d, null, 2) + "\n")' deployments/testnet.json HashProve
```

If the lost transaction arrives later after all, there is one contract too many. It does no harm.

**D. Look up the model ID.** `KEY` is the program key as `0x` and 64 digits, not its name. The `2` at the end stands for `YES` only
(`4` is `within-limits`, `6` is `both`).

```
KEY=0x00b7a890fd9e87e628a3e61afcf69513c75e084c8b685693477678d7bec59e50
ZERO=0x0000000000000000000000000000000000000000000000000000000000000000
cast call $CONTRACT "modelIdOf(address,bytes32,bytes32,bytes32,uint16)(bytes32)" $ADDRESS $COMMITMENT $KEY $ZERO 2 --rpc-url https://$NET.hashio.io/api
```

**E. Look up a task.** If the answer is only zeros, the task is not settled.

```
cast call $CONTRACT "settledTask(address,bytes32)(bytes32)" $ADDRESS $TASK --rpc-url https://$NET.hashio.io/api
```

## What to back up

| What | Why |
|---|---|
| The key file and its password, in different places | Without both, you can never write to your log or withdraw your models again. Nobody can restore them. |
| The folder `receipts`, until every client has its receipt | Each receipt holds a random number that exists nowhere else. Without it, nobody can show that the proof was sealed. |
| `deployments/mainnet.json` | `deploy` and `inscribe` need it to go on after a break. It holds the addresses of the contracts, and the topics of your certificates. While `deploy` runs, it also holds a signed transaction. There is no key in it. |
| This version of the package | `contract`, `register` and `settle` accept only a contract with the code of the same package. A later version may hold other code, and would refuse yours. |
| The topic, the model record, the contract, the model ID and the tasks | You need them in almost every command. |
| The program file and its SHA-256 | Without the exact file, nobody can make new proofs for your key. |
| For every proof: the bundle, the request file, the token file, the FlashProve proof file, and the model's public files | Without them, nobody can tie the proof to its text later. Keep them as private as the prompt. |

Do not back up FlashProve's secret key directory. FlashProve
[forbids every copy](https://github.com/anthropics/FlashProve/blob/v0.16.0/docs/limits.md#the-conditions), because a restored copy
can give away the model's weights.

## What nobody can undo

Topics and contracts have an expiry date ([known limits](../SECURITY.md#known-limits)). But no key can take back any of this:

- **A topic.** No key can delete it, and no key can give it another key.
- **A message.** Model records with their names and links, seals, public proofs and reasons stay as they are.
- **A withdrawal.** In the log, you can write a new model record, with a new number. In the contract, your address can never
  register the same values again.
- **A contract.** No key can change it, stop it or delete it.
- **A registration and a settled proof.**
- **The terms of the mine:** the first day, the pots, the commissions, the account that gets them, the account that proposes, and the
  token's name and maximum. Only the list of programs can change.
- **A mined proof, and a vote.**
- **A certificate**, with the prompt and the reply if you added them.
- **HBAR that you sent to a wrong address.**

If somebody steals your key, or you lose it, you cannot lock the old log. Make a new key, a new topic and a new registration. Tell
your clients from which day on the old ones no longer count.
