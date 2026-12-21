# HashProve for ChatGPT

Check which AI model wrote a reply, and whether a text is the one that was sealed on the Hedera ledger.

[HashProve](https://coldai.org/hashprove/) checks proofs made with Anthropic's open-source
[FlashProve](https://github.com/anthropics/FlashProve), and records proofs and seals on Hedera, a public ledger that
nobody can rewrite. It is made by ColdAI LLC and is open source under the Apache-2.0 licence:
[github.com/ColdAI-org/hashprove](https://github.com/ColdAI-org/hashprove). It is an independent project, not affiliated
with Anthropic, Hedera, Succinct or trustless-ai.

## What it does

The app connects ChatGPT to HashProve's MCP server at `https://hashprove.dev/mcp` and one skill, `check-ai-reply`. When you share a HashProve proof, a receipt, a
sealed text or a reference to one on Hedera, ChatGPT can check it for you:

| Tool | What it does |
|---|---|
| `check_text` | Checks that a text is the one that was sealed on Hedera, and since when. It does not show who wrote it. |
| `audit_log` | Reads a provider's HashProve log on Hedera: which models it registered, and its seals and public proofs. |
| `inspect_proof` | Shows what a proof or receipt claims about itself, without checking it. |

## What it does not do

This app only checks. It seals nothing, has no wallet, holds no keys, makes no payments and needs no account. A
proof shows how well a reply fits a model that you name; it cannot tell you which model to expect. A seal shows that a
text has not changed since it was sealed; it does not show who wrote it or whether it is true.

## Checking a proof itself

One proof check takes more computing than the free server may spend on a request, so this app does not check the
zero-knowledge proof. It sends you to [hashprove.dev/#check](https://hashprove.dev/#check), which checks it in your own
browser, or to `npx hashprove check` on your own computer.

## Your data

The server at hashprove.dev runs on Cloudflare. It reads the records you name from Hedera's public mirror nodes and
keeps nothing from one request to the next, except counts for its rate limits for a minute. ColdAI stores nothing of
what you check; Cloudflare handles the requests as it handles any website's. Privacy policy: [hashprove.dev/privacy](https://hashprove.dev/privacy).

## Support

[coldai.org/contact](https://coldai.org/contact/). Known limits of HashProve: [hashprove.dev](https://hashprove.dev/).
HashProve has not been audited by an outside firm.
