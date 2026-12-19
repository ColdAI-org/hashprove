// A stand-in for HashPack: WalletConnect's client on the wallet's side, and Hedera's own SDK, which signs with a key that only the
// tests have. HashPack itself cannot run here, so only a trial with the real app shows that it agrees.
import { SignClient } from "@walletconnect/sign-client";
import { Client, Transaction } from "@hiero-ledger/sdk";

// Otherwise all clients in one program share their connection, and the page would talk to itself.
process.env.DISABLE_GLOBAL_CORE = "true";

/** A place for WalletConnect's client to keep its notes: the browser has a database for that. */
export function memory() {
  const all = new Map();
  return {
    getKeys: async () => [...all.keys()],
    getEntries: async () => [...all.entries()],
    getItem: async (k) => all.get(k),
    setItem: async (k, v) => void all.set(k, v),
    removeItem: async (k) => void all.delete(k),
  };
}

/**
 * @param relay the address of the stand-in for WalletConnect's server
 * @param node the address of the stand-in for a node, which is 0.0.3
 * @param key a private key of Hedera's SDK, and `account` the account that it belongs to
 */
export async function openHashPack({ relay, node, account, key, network = "testnet" }) {
  const metadata = { name: "Stand-in", description: "For tests", url: "http://localhost", icons: [] };
  const client = await SignClient.init({ projectId: "0".repeat(32), relayUrl: relay, storage: memory(), telemetryEnabled: false, metadata });
  const hedera = Client.forNetwork({ [node]: "0.0.3" });
  const refused = { code: 5000, message: "User rejected." };
  const hashpack = {
    asked: [], // every transaction that came in
    connects: true, // whether its owner lets a website connect
    next: [], // what its owner does with the next transactions, one after the other: "approve", "decline" or "ignore"
    pair: (uri) => client.pair({ uri }),
    close: async () => (hedera.close(), await client.core.relayer.transportClose()),
  };
  client.on("session_proposal", async ({ id, params }) => {
    hashpack.proposal = params;
    if (!hashpack.connects) return client.reject({ id, reason: refused });
    const { methods, events } = params.optionalNamespaces.hedera;
    await client.approve({ id, namespaces: { hedera: { accounts: [`hedera:${network}:${account}`], methods, events } } });
  });
  client.on("session_request", async ({ id, topic, params }) => {
    const { method, params: p } = params.request;
    const transaction = Transaction.fromBytes(Buffer.from(p.transactionList, "base64"));
    hashpack.asked.push({ method, signer: p.signerAccountId, chain: params.chainId, transaction });
    const does = hashpack.next.shift() ?? "approve";
    const answer = (response) => client.respond({ topic, response: { id, jsonrpc: "2.0", ...response } });
    if (does === "ignore") return;
    if (does === "decline") return answer({ error: refused });
    try {
      await answer({ result: (await (await transaction.sign(key)).execute(hedera)).toJSON() });
    } catch (e) {
      await answer({ error: { code: 9000, message: e.message } });
    }
  });
  return hashpack;
}
