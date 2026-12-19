# Seal texts for other people

You do not need this page to seal your own texts: [TEXTS.md](TEXTS.md) and [AI-APPS.md](AI-APPS.md) say how.

A company can run a service for its people. Then they need no Hedera account, and they can seal right in ChatGPT and Claude on the
web. The HashProve project runs no such service itself.

By 2026-12-19, this had run only on a stand-in network on one computer, and not inside the real ChatGPT and Claude. So do all steps on
testnet first.

## Who pays

| How you start it | Who pays for the seals | Sealing inside ChatGPT and Claude |
|---|---|---|
| without `--paid-to` | you: $2.60 a day at most on usual days, and $6.92 at Hedera's list price, however many people use it | yes |
| with `--paid-to 0.0.N` | whoever sends a text pays $0.001 for it, to this account | no: a chat cannot pay |

The service writes one message every 10 seconds at most, and none when nobody seals. One message stands for all texts that arrived
in the meantime. That is why the cost has a limit. At $0.047 for one HBAR, $6.92 is about 150 HBAR. The computer comes on top.

## What it needs

- **A computer that is always on**, with Node.js 22.15 or later. `npx` comes with it, and fetches HashProve by itself.
- **One process.** Do not run two for the same service: each would write its own messages and count its own limits.
- **Connections to the outside:** to Hedera's nodes, to a mirror node and, for payments, to the payment processor.
- **A proxy**, if people use it from other computers: a web server in front of it that does HTTPS. The tool takes a service without
  HTTPS only on the same computer. The proxy has to wait at least 90 seconds for an answer. If its log of visitors is on, it keeps
  IP addresses, and the service itself does not.
- **No database.** It stores nothing.

## Start it

**1. Make a key for the service alone.** It lies on a computer that is always on. So use it for nothing else, and keep only enough
HBAR for some days in its account. Then a thief gets little.

```
NET=testnet
npx hashprove account hashprove-service --network $NET
```

You should see an address, and where you get free HBAR for testnet. When the HBAR has arrived, you should see the number of the
account and its balance.

**2. Make a log with this key.** Only the key that made a log can write to it.

```
npx hashprove topic --network $NET --account hashprove-service
```

You should see `topic 0.0.6000` with your own number. Keep it:

```
SERVICE_TOPIC=0.0.6000
```

**3. Start the service.**

```
npx hashprove serve --network $NET --account hashprove-service --topic $SERVICE_TOPIC
```

You should see what it costs a day at most, the account that pays, and at the end `SERVING on http://127.0.0.1:8080`. On mainnet, it
first asks you to type `mainnet`.

| Option | What it does | Without it |
|---|---|---|
| `--topic 0.0.N` | the log for the seals | it does not start |
| `--port N` | the port where it listens | 8080 |
| `--host H` | the address where it listens. If the proxy is on another computer, use `0.0.0.0`, and let only the proxy reach the port | `127.0.0.1`, so only this computer reaches it |
| `--behind-proxy` | takes the caller's IP address from the last entry of the header `X-Forwarded-For` | it takes the address that connects |
| `--paid-to 0.0.N` | asks $0.001 for each text, and this account gets the money | you pay for all texts |
| `--processor URL` | another payment processor | Blocky402 |
| `--yes` | does not ask you to type `mainnet` | it asks |

**Use `--behind-proxy` always behind a proxy, and never without one.** If you leave it out, all people behind the proxy count as one
caller and share one limit. If you use it without a proxy, anybody can write a false address into the header and get around the
limit. The proxy has to add the caller's address as the last entry.

**If the service has to start again by itself**, for example after a power cut, nobody is there to type. Then add
`--keep-password` in step 1 and `--yes` in step 3. The password lies in a file next to the key, and whoever can read both has the
account. That is one more reason to keep little HBAR there.

## Test it

Open a second terminal window. For a service on another computer, use its address with `https://`:

```
NET=testnet
SERVICE=http://127.0.0.1:8080
curl -s $SERVICE/api/health
```

You should see the network, your topic, and with `paid` whether people pay for their texts. Then seal a text and check it:

```
echo "The answer is 42." > answer.txt
npx hashprove text seal answer.txt --network $NET --service $SERVICE
npx hashprove text check answer.txt.seal.json --network $NET
```

You should see `SEALED`, and then `UNCHANGED since` with the time.

## Put it online

1. Do steps 1 to 3 again on mainnet, with a new key and a new log.
2. Let an address of yours lead to the proxy, and the proxy to the service. Below, put it in place of `https://seal.example.com`.
3. Run the test again from another computer, with `NET=mainnet` and this address.
4. Look at the balance of the service's account from time to time. When it is empty, nobody can seal.
5. Keep a copy of the key, of its password and of the log's number, in different places. Without the key, you need a new log. The
   old seals stay valid.

To stop the service, press Ctrl-C, or send the process the signal `TERM`. Whoever waits for a seal still gets it. To go on, start it
with the same command. If it stays off for good, the seals stay valid, and people can check them without it.

## How people use it

**On the command line,** they add `--service https://seal.example.com` to `text seal`, or set `HASHPROVE_SERVICE` to this address.

**In Claude Code, Cursor and other apps on their own computer,** they follow [AI-APPS.md](AI-APPS.md), skip the account, and put
`--service https://seal.example.com` in place of `--network mainnet`.

**In Claude on the web.** This works on every plan. The free one has room for one such connector.

1. Open [claude.ai/customize/connectors](https://claude.ai/customize/connectors). Press **Add**, then **Add custom connector**.
2. Enter `https://seal.example.com/mcp`, and press **Continue**.
3. As the sign-in method, choose **No sign-in**. Press **Add**.
4. In a chat, press **+**, then **Connectors**, and switch it on.

On Team and Enterprise, an owner of the organization adds it first, under
[Organization settings > Connectors](https://claude.ai/admin-settings/connectors). After that, the members find it in their own list
and press **Connect**.

**In ChatGPT on the web.** OpenAI names the plans Business, Enterprise and Edu for it. On Business, only admins and owners can add
it. On the other two, admins can allow it to others.

1. Open [chatgpt.com/plugins](https://chatgpt.com/plugins). Press the plus button, then **Add custom MCP server**.
2. Enter a name. Under **Connection**, enter `https://seal.example.com/mcp`. Choose **No authentication**.
3. Read the warning, tick **I understand and want to continue**, and press **Create as a plugin**.
4. Install the new plugin, and start a new chat. Type `@`, choose the plugin, and ask.

Both lists come from the help pages of
[Anthropic](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) and
[OpenAI](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), read on 2026-12-19.

The receipt then stands in the chat, and not in a file. People have to save it, because nobody can check the seal without it.

**Anybody who knows the address can use the service.** It asks for no sign-in. If only your people should use it, let the proxy or
your network keep others out.

## Limits

| Who | How often in a minute |
|---|---|
| one IP address, from the command line or an app on somebody's own computer | 600 texts |
| one user of ChatGPT | 20 calls |
| everybody behind one IP address, from ChatGPT or Claude. Their users come from a few addresses | 300 calls |

A text can have 100,000 bytes at most.

## What it gets to see

| How people use it | What the service gets |
|---|---|
| on the command line, or in an app on their own computer | a fingerprint of the text and the IP address. The text stays with them |
| in ChatGPT or Claude on the web | the text itself, because the chat sends it there. From ChatGPT, also an ID without a name for each user |

All of that stands in memory only: the address and the ID for a minute at most, for the limits, and the text until it is sealed. The
service writes none of it down. But you run the computer, so people have to trust you with it. Tell them so before they use it.

## Let people pay for each text

With `--paid-to`, AI agents and other programs pay for single requests with the standard x402. Nobody has to sign up.

**1.** Choose the account that gets the money. The service does not need its key, so keep that key somewhere else. Start the service
with this at the end of the command:

```
--paid-to 0.0.7000
```

You should see a line with `every text earns $0.0010` and this account.

**2. Let this account take USDC.** USDC is a token that stands for a dollar. On Hedera, an account gets only the tokens that it has
allowed ("associated"). The official x402 client pays only in USDC, unless its owner allows more. So most AI agents cannot pay you
before this step. Allow the token once, in the wallet of the account that gets the money:

| Network | Number of the USDC token |
|---|---|
| mainnet | `0.0.456858` |
| testnet | `0.0.429274` |

Then start the service again. It should say `in HBAR or USDC`. Before this step, it says `Most AI agents pay only in USDC`.

**3. Pay for a text yourself.** Sign with a key whose account has some HBAR and is not the one that gets the money:

```
npx hashprove text seal answer.txt --out paid.json --network $NET --service $SERVICE --pay hbar --account hashprove-testnet
```

You should see the price and the account that gets it, and at the end `SEALED`. Then look at that account. `--pay usdc` pays in
USDC.

Any other x402 client can pay too. It works like this:

1. The service answers `402 Payment Required`. The header `PAYMENT-REQUIRED` has the price and the account that gets it.
2. The caller signs a transfer of this amount to this account, and asks again with the header `PAYMENT-SIGNATURE`.
3. A payment processor checks the payment. Unless you chose another one, this is Blocky402, which other people run.
4. The service seals the text.
5. Only then does the processor hand the transfer to Hedera. It pays the network's fee.

| Question | Answer |
|---|---|
| Can the processor take more, or send the money elsewhere? | No. The caller signed the amount and the receiver. |
| What if the seal fails? | The caller pays nothing, because the payment comes after the seal. |
| What if the payment fails? | The caller gets no receipt. Your account has paid for the message, less than a tenth of a cent. |
| What if the processor takes the payment and then gives no answer? | The caller still gets the seal. |
| Can a service ask for a high price? | It can ask. This tool never signs more than one cent for a request. |
| HBAR or USDC? | HBAR always works. USDC works only after step 2. |

We tested this with the official packages `@x402/fetch` and `@x402/hedera`, version 2.34.0, on one computer. Nobody has paid real
money this way yet.
