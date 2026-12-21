---
name: check-ai-reply
description: Check a sealed text, a provider's HashProve log or what a HashProve proof claims, with HashProve's tools, and explain honestly what the result shows and what it does not. Use when someone asks whether a text is the one sealed on Hedera, which models an AI provider registered, or what a HashProve proof or receipt says.
---

# Check an AI reply with HashProve

HashProve's tools come from its server at https://hashprove.dev/mcp. They only read public records: nothing you do here
seals, pays or signs anything. If the user asks you to seal a text, say that this app only checks, and that they can
seal with HashProve's own program or at https://hashprove.dev with their own Hedera account.

## Pick the tool

- A text with the receipt of its seal: `check_text`.
- A provider's log, to see which models it registered and what it published: `audit_log`.
- A proof file or receipt, to see what it claims: `inspect_proof`. Never report its values as facts.
- To check the zero-knowledge proof itself, send the user to https://hashprove.dev/#check, which checks it in their own
  browser, or to `npx hashprove check` on their own computer. This app does not check proofs.

## Say what the result means, and no more

- Quote the tool's `result` and `meaning`.
- A seal shows that a text has not changed since a time on the ledger. It does not show who or which model wrote it, or
  whether it is true.
- A proof shows how well a reply fits one particular model. The model to check against must come from a source the
  user trusts, such as the provider's own log, never from whoever sent the proof.
- "Nothing decided" says nothing against the text or the log: say what was missing.
- Give the HashScan link from the answer, so the user can see the record themselves.
- HashProve has not been audited by an outside firm. Say so if the user asks how far to trust it.
- Give no investment advice about any token.
