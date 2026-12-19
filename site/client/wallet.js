// The way to HashPack, through WalletConnect: a server that passes encrypted messages on between this page and the wallet. This file
// is large, so the page loads it only when somebody connects.
import SignClient from "@walletconnect/sign-client";
import encodeQR from "qr";

const METHOD = "hedera_signAndExecuteTransaction"; // HIP-820: the wallet shows the transaction, and signs it if its owner approves
const LEFT = { code: 6000, message: "The visitor disconnected" };
const BLOCKED =
  "This page could not reach relay.walletconnect.org, which passes its messages on to HashPack. A firewall or an ad blocker may be in the way.";

/**
 * @param project the number under which WalletConnect knows this website. It is no secret
 * @param relay another server than WalletConnect's, and `storage` another place than the browser's database: for tests
 * @param patience how long to wait for that server, in milliseconds. Its own client would wait forever
 */
export async function openWallet({ project, network, url, relay, storage, patience = 20_000 }) {
  const chain = `hedera:${network}`;
  const within = (promise) => {
    let timer;
    const end = new Promise((_, no) => (timer = setTimeout(no, patience, new Error(BLOCKED))));
    return Promise.race([promise, end]).finally(() => clearTimeout(timer));
  };
  const client = await within(
    SignClient.init({
      projectId: project,
      relayUrl: relay,
      storage,
      telemetryEnabled: false,
      metadata: { name: "HashProve", description: "Seals a text on Hedera", url, icons: [`${url}/apple-touch-icon.png`] },
    }),
  );
  // One connection at a time. When their server cannot be reached, for example because of an ad blocker, their client (2.21.8) starts
  // the next try from inside the failed one, without any pause, until the whole page stands still.
  const { relayer } = client.core;
  const start = relayer.connect.bind(relayer);
  let trying;
  relayer.connect = (...args) => (trying ??= start(...args).finally(() => (trying = undefined)));

  const accountsOf = (session) =>
    (session?.namespaces.hedera?.accounts ?? []).filter((a) => a.startsWith(`${chain}:`)).map((a) => a.slice(chain.length + 1));
  let session = client.session.getAll().findLast((s) => accountsOf(s).length && s.expiry * 1000 > Date.now());
  for (const event of ["session_delete", "session_expire"]) client.on(event, ({ topic }) => topic === session?.topic && (session = undefined));

  return {
    /** The accounts that the wallet lets this page ask for. None: it is not connected. */
    accounts: () => accountsOf(session),

    /** Connects a wallet. `show` gets the code that the wallet has to see, and has five minutes. */
    async connect(show) {
      const { uri, approval } = await within(
        client.connect({ optionalNamespaces: { hedera: { chains: [chain], methods: [METHOD], events: ["accountsChanged", "chainChanged"] } } }),
      );
      show(uri);
      session = await approval().catch((e) => {
        throw new Error(/expired/i.test(e.message) ? "Nobody approved the connection within five minutes." : "You declined the connection in HashPack.");
      });
      if (!accountsOf(session).length) throw new Error(`HashPack gave no account on Hedera’s ${network === "mainnet" ? "main" : "test"} network.`);
      return accountsOf(session);
    },

    /** Has the wallet sign a transaction and hand it in. `sent` gets the request's number once the wallet can see it. */
    async ask(account, transaction, sent = () => {}) {
      if (!session) throw new Error("HashPack is not connected any more. Connect it again");
      const { topic } = session;
      client.once("session_request_sent", ({ id }) => sent({ request: id, topic }));
      const transactionList = btoa(String.fromCharCode(...transaction));
      const params = { signerAccountId: `${chain}:${account}`, transactionList };
      return client.request({ topic, chainId: chain, request: { method: METHOD, params } });
    },

    async leave() {
      const { topic } = session ?? {};
      session = undefined;
      if (topic) await within(client.disconnect({ topic, reason: LEFT })).catch(() => {});
    },
  };
}

/** A QR code with the empty margin that scanners want: how many squares it has in a row, and the path that draws the dark ones. */
export function draw(text) {
  const rows = encodeQR(text, "raw", { ecc: "low", border: 4 });
  const path = rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")));
  return { size: rows.length, path: path.join("") };
}
