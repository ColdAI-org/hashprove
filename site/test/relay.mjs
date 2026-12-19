// A stand-in for WalletConnect's server. It passes messages from one client to another, by channel, and keeps them for clients
// that come later. As the real one, it cannot read them. `seen` is everything that it was told, and it loses every message whose
// tag is in `lost`.
import { WebSocketServer } from "ws";

export async function openRelay(port = 0) {
  const server = new WebSocketServer({ host: "127.0.0.1", port });
  await new Promise((ok) => server.once("listening", ok));
  const clients = new Map(); // socket: who it is, and its channels
  const kept = []; // messages
  const seen = [];
  const lost = new Set();
  let number = 1;

  const asEvent = ({ topic, message, tag, publishedAt }) => ({ topic, message, tag, publishedAt });
  const hand = (socket, m) =>
    socket.send(JSON.stringify({ id: number++, jsonrpc: "2.0", method: "irn_subscription", params: { id: `on ${m.topic}`, data: asEvent(m) } }));
  const forClient = (socket, topic) => kept.filter((m) => m.topic === topic && m.from !== clients.get(socket).who);
  function publish(socket, topic, message, tag) {
    if (lost.has(tag)) return;
    const { who } = clients.get(socket);
    const m = { topic, message, tag, from: who, publishedAt: Date.now() };
    kept.push(m);
    for (const [other, c] of clients) if (c.who !== who && c.topics.has(topic)) hand(other, m);
  }
  /** Returns what to do after the answer has gone out. */
  function subscribe(socket, topic) {
    const { topics } = clients.get(socket);
    if (topics.has(topic)) return () => {};
    topics.add(topic);
    return () => forClient(socket, topic).forEach((m) => hand(socket, m));
  }

  const methods = {
    irn_subscribe: (socket, { topic }) => [`on ${topic}`, subscribe(socket, topic)],
    irn_batchSubscribe: (socket, { topics }) => {
      const then = topics.map((t) => subscribe(socket, t));
      return [topics.map((t) => `on ${t}`), () => then.forEach((f) => f())];
    },
    irn_batchFetchMessages: (socket, { topics }) => [{ messages: topics.flatMap((t) => forClient(socket, t)).map(asEvent), hasMore: false }],
    irn_unsubscribe: (socket, { topic }) => [clients.get(socket).topics.delete(topic)],
    irn_publish: (socket, { topic, message, tag }) => [true, () => publish(socket, topic, message, tag)],
    // Two steps of a connection, in one message each. The server signs up whoever sends them for the answers.
    wc_proposeSession: (socket, { pairingTopic, sessionProposal }) => [true, () => (subscribe(socket, pairingTopic)(), publish(socket, pairingTopic, sessionProposal, 1100))],
    wc_approveSession: (socket, { pairingTopic, sessionTopic, sessionProposalResponse, sessionSettlementRequest }) => [
      true,
      () => {
        subscribe(socket, sessionTopic)();
        publish(socket, pairingTopic, sessionProposalResponse, 1101);
        publish(socket, sessionTopic, sessionSettlementRequest, 1102);
      },
    ],
  };

  server.on("connection", (socket, request) => {
    const token = new URL(request.url, "http://x").searchParams.get("auth"); // a signed note that says who this is
    const { iss: who } = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    clients.set(socket, { who, topics: new Set() });
    socket.on("close", () => clients.delete(socket));
    socket.on("message", (data) => {
      const { id, method, params } = JSON.parse(data);
      if (!method) return; // the client has taken a message
      seen.push({ method, params });
      const [result, then] = methods[method](socket, params);
      socket.send(JSON.stringify({ id, jsonrpc: "2.0", result }));
      then?.();
    });
  });
  return {
    url: `ws://127.0.0.1:${server.address().port}`,
    seen,
    lost,
    close() {
      for (const socket of server.clients) socket.terminate();
      server.close();
    },
  };
}
