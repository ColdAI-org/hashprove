// Writing with Hedera's own SDK: topics and messages, and the NFTs that point at hashinals.
import { hbarPrice, read } from "./hedera.js";
import { isEntityId, sleep, stop } from "./util.js";

/** Dollars for each write: about, and at most. The network refuses to charge more than the second. */
const PRICES = { topic: [0.02, 0.1], message: [0.0008, 0.01], collection: [1, 2.5], mint: [0.02, 0.1] };
export const price = (writes) =>
  [0, 1].map((i) => Object.entries(writes).reduce((sum, [kind, n]) => sum + PRICES[kind][i] * n, 0));

const nodes = (H, net) => (net.node ? H.Client.forNetwork({ [net.node]: "0.0.3" }) : H.Client.forName(net.name));

async function accountOf(net, wallet) {
  const found = await read(net, `/api/v1/accounts/${wallet.address}?transactions=false`);
  if (!isEntityId(found?.account)) stop(`${net.name} has no account for ${wallet.address}: send it some HBAR first`);
  return found;
}

/**
 * Signs a transfer that somebody else hands in and pays the network's fee for, as base64. It can take effect only once, and
 * only within two minutes. `token`: a token's ID, or nothing for HBAR.
 */
export async function signTransfer(net, wallet, { payTo, amount, token, feePayer }) {
  const payer = (await accountOf(net, wallet)).account;
  if (feePayer === payer) stop("the service wants you to pay the network's fee as well: nothing was signed");
  const H = await import("@hiero-ledger/sdk");
  const client = nodes(H, net);
  try {
    const tx = new H.TransferTransaction().setTransactionId(H.TransactionId.generate(feePayer));
    if (token) tx.addTokenTransfer(token, payer, -amount).addTokenTransfer(token, payTo, Number(amount));
    else tx.addHbarTransfer(payer, H.Hbar.fromTinybars(-amount)).addHbarTransfer(payTo, H.Hbar.fromTinybars(amount));
    await tx.freezeWith(client).sign(H.PrivateKey.fromStringECDSA(wallet.privateKey.slice(2)));
    return Buffer.from(tx.toBytes()).toString("base64");
  } finally {
    client.close();
  }
}

export async function openLedger(net, wallet) {
  const found = await accountOf(net, wallet);
  const dollarsPerHbar = await hbarPrice(net);

  const H = await import("@hiero-ledger/sdk");
  const client = nodes(H, net);
  const key = H.PrivateKey.fromStringECDSA(wallet.privateKey.slice(2));
  client.setOperator(found.account, key);
  client.setRequestTimeout(40_000); // the SDK would go on for minutes, while somebody waits
  if (net.node) client.setNodeMinBackoff(250).setNodeMinReadmitPeriod(250); // a single node has no stand-in: ask it again soon

  async function send(kind, tx) {
    const most = Math.ceil((PRICES[kind][1] / dollarsPerHbar) * 1e8);
    tx.setMaxTransactionFee(H.Hbar.fromTinybars(most)).setMaxAttempts(8);
    // One ID, whatever the SDK repeats: so nothing is written twice, and its fate can be looked up.
    tx.setRegenerateTransactionId(false).freezeWith(client);
    const id = String(tx.transactionId);
    const unclear = [H.Status.DuplicateTransaction, H.Status.TransactionExpired]; // the answer to a repeated one
    let lost; // what went wrong, unless a node clearly refused: then only the receipt tells what became of it
    try {
      await tx.execute(client).catch((e) => {
        if (e.status && !unclear.includes(e.status)) throw e;
        lost = e;
      });
      const receipt = await new H.TransactionReceiptQuery().setTransactionId(id).execute(client, lost ? 20_000 : 40_000);
      if (receipt.status === H.Status.Success) return receipt;
      throw receipt;
    } catch (e) {
      if (e.status) return stop(`${net.name} did not take the ${kind}: ${e.status} (transaction ${id})`);
      const why = (lost ?? e).message;
      return stop(`${net.name} gave no clear answer, so the ${kind} may or may not be there. Look up transaction ${id}. ${why}`);
    }
  }

  return {
    account: found.account,
    publicKey: key.publicKey.toStringRaw(),
    close: () => client.close(),

    /** A topic that only this key can write to. With no admin key, nobody can ever edit or delete it. */
    async createTopic(memo) {
      const tx = new H.TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(key.publicKey);
      return String((await send("topic", tx.setAutoRenewAccountId(found.account))).topicId);
    },

    /** Writes one message, then waits until the mirror node shows the same message under the same running hash. */
    async submit(topic, message) {
      const tx = new H.TopicMessageSubmitTransaction().setTopicId(topic).setMessage(message).setMaxChunks(1);
      // A topic can charge a fee of its own for every message (HIP-991). This limit of zero has the network refuse it.
      tx.setCustomFeeLimits([new H.CustomFeeLimit().setAccountId(found.account).setFees([new H.CustomFixedFee().setAmount(0)])]);
      const receipt = await send("message", tx);
      const sequence = Number(receipt.topicSequenceNumber);
      for (let waited = 0; waited < 60; waited += 1.5) {
        const m = await read(net, `/api/v1/topics/${topic}/messages/${sequence}`);
        if (m) {
          const same =
            Buffer.from(m.message, "base64").equals(Buffer.from(message)) &&
            Buffer.from(m.running_hash, "base64").equals(Buffer.from(receipt.topicRunningHash));
          if (!same) stop(`the mirror node shows another message ${sequence} in ${topic} than the one just written`);
          return { sequence, timestamp: m.consensus_timestamp };
        }
        await sleep(1500);
      }
      return stop(`message ${sequence} is on ${topic}, but the mirror node does not show it yet`);
    },

    /** An NFT collection whose only key mints. Nobody can freeze, wipe, pause or change what it holds. */
    async createCollection(name) {
      const tx = new H.TokenCreateTransaction()
        .setTokenName(name)
        .setTokenSymbol("HASHPROVE")
        .setTokenType(H.TokenType.NonFungibleUnique)
        .setSupplyType(H.TokenSupplyType.Infinite)
        .setTreasuryAccountId(found.account)
        .setAutoRenewAccountId(found.account)
        .setSupplyKey(key.publicKey);
      return String((await send("collection", tx)).tokenId);
    },

    async mint(token, uri) {
      const tx = new H.TokenMintTransaction().setTokenId(token).setMetadata([Buffer.from(uri)]);
      return Number((await send("mint", tx)).serials[0]);
    },
  };
}
