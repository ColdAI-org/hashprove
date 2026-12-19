// A stand-in for Hedera: a consensus node that Hedera's own SDK talks to over gRPC, and a mirror node over HTTP.
// It checks what the network checks for the transactions HashProve sends (signature, submit key, fee, size), and its
// mirror node can lie. It is no proof that the real network takes a transaction: only a testnet run is.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import grpc from "@grpc/grpc-js";
import * as HieroProto from "@hiero-ledger/proto";
import { PublicKey } from "@hiero-ledger/sdk";
import { runningHash } from "../../src/hedera.js";

const { proto } = HieroProto;
const OK = proto.ResponseCodeEnum;
const FEES = { topic: 0.02, message: 0.0008, token: 1, mint: 0.02, allow: 0.05, call: 0.005 }; // dollars
const RATE = { cent_equivalent: 5, hbar_equivalent: 1 };
const DAYS = 86_400;
const num = (v) => Number(v?.toString() ?? 0);
const id = (v, field) => `0.0.${num(v?.[field])}`;

export async function fakeHedera({ account = "0.0.1001", publicKey, address }) {
  const state = {
    signers: new Map([[account, publicKey]]), // who can pay here: an account and its public key
    topics: new Map(), tokens: new Map(), receipts: new Map(), contracts: new Map(), accounts: new Map(),
    findContract: null, findToken: null, lie: {}, sent: 0, last: null, poor: false, refuse: null, refuseAfter: 0, loseAnswers: 0, repeated: "DUPLICATE_TRANSACTION",
    transactions: [], tinybars: 100_00000000, since: 1_700_000_000, nodes: ["0.0.3"], // what only the website asks for
    evm: null, // the chain that has the contracts, see harness.js: `now`, `read`, `send` and the `address` of an entity
  };
  let next = 5000;
  /** Puts a message at the end of a topic. */
  const post = (topic, bytes, over = {}) => {
    const { messages } = state.topics.get(topic);
    clock += 1_234_567_891n;
    const timestamp = `${clock / 1_000_000_000n}.${String(clock % 1_000_000_000n).padStart(9, "0")}`;
    const m = { topic, sequence: messages.length + 1, timestamp, payer: account, bytes: Buffer.from(bytes), ...over };
    m.hash = runningHash(messages.at(-1)?.hash ?? Buffer.alloc(48), m);
    messages.push(m);
    return m;
  };
  let clock = 1_800_000_000n * 1_000_000_000n;

  const now = () => `${clock / 1_000_000_000n}.${String(clock % 1_000_000_000n).padStart(9, "0")}`;
  /** Keeps a transaction, as the mirror node lists it. */
  function keep(body, entity_id, result = "SUCCESS") {
    const { accountID, transactionValidStart: start } = body.transactionID;
    const transaction_id = `${id(accountID, "accountNum")}-${num(start.seconds)}-${String(start.nanos).padStart(9, "0")}`;
    const name = { consensusCreateTopic: "CONSENSUSCREATETOPIC", consensusSubmitMessage: "CONSENSUSSUBMITMESSAGE" }[body.data] ?? body.data.toUpperCase();
    state.transactions.push({ transaction_id, name, entity_id, result, consensus_timestamp: now(), nonce: 0, scheduled: false });
  }

  async function apply(body, signed) {
    // A compressed ECDSA key has 33 bytes, and an Ed25519 key has 32.
    const signedBy = (hex) =>
      signed.sigMap.sigPair.some((p) => {
        const signature = hex.length === 64 ? p.ed25519 : p.ECDSASecp256k1;
        return signature && (hex.length === 64 ? PublicKey.fromStringED25519(hex) : PublicKey.fromStringECDSA(hex)).verify(signed.bodyBytes, signature);
      });
    const payer = id(body.transactionID.accountID, "accountNum");
    if (!state.signers.has(payer)) return { status: OK.PAYER_ACCOUNT_NOT_FOUND };
    if (!signedBy(state.signers.get(payer))) return { status: OK.INVALID_SIGNATURE };
    const hbar = (dollars) => (dollars * 100 * RATE.hbar_equivalent) / RATE.cent_equivalent;
    const kind = { consensusCreateTopic: "topic", consensusSubmitMessage: "message", tokenCreation: "token", tokenMint: "mint", cryptoApproveAllowance: "allow", contractCall: "call" }[body.data];
    if (num(body.transactionFee) / 1e8 < hbar(FEES[kind])) return { status: OK.INSUFFICIENT_TX_FEE };
    if (state.poor) return { status: OK.INSUFFICIENT_PAYER_BALANCE };
    if (state.refuse === kind) return { status: OK.BUSY };
    state.sent++;
    state.last = body;
    if (kind === "message" && state.refuseAfter && !--state.refuseAfter) state.refuse = kind;

    if (kind === "topic") {
      const t = body.consensusCreateTopic;
      const topic = `0.0.${next++}`;
      state.topics.set(topic, { memo: t.memo, admin: t.adminKey ?? null, submit: t.submitKey ?? null, messages: [] });
      keep(body, topic);
      return { status: OK.SUCCESS, topicID: { topicNum: next - 1 } };
    }
    if (kind === "message") {
      const { topicID, message, chunkInfo } = body.consensusSubmitMessage;
      const topic = id(topicID, "topicNum");
      if (!state.topics.has(topic)) return { status: OK.INVALID_TOPIC_ID };
      if (message.length > 1024) return { status: OK.MESSAGE_SIZE_TOO_LARGE };
      const { submit } = state.topics.get(topic);
      if (submit && !signedBy(key(submit).key)) return { status: OK.INVALID_SIGNATURE };
      const m = post(topic, message, { chunks: chunkInfo?.total ?? null, payer });
      keep(body, topic);
      return { status: OK.SUCCESS, topicSequenceNumber: m.sequence, topicRunningHash: m.hash, topicRunningHashVersion: 3 };
    }
    if (kind === "token") {
      state.tokens.set(`0.0.${next}`, { ...body.tokenCreation, nfts: [] });
      return { status: OK.SUCCESS, tokenID: { tokenNum: next++ } };
    }
    if (kind === "allow" || kind === "call") {
      // A node takes such a transaction first, and then the chain decides
      const { contractID, gas, functionParameters } = body.contractCall ?? {};
      const [{ tokenId, spender, owner, amount } = {}] = body.cryptoApproveAllowance?.tokenAllowances ?? [];
      if (owner && id(owner, "accountNum") !== payer) return { status: OK.INVALID_SIGNATURE };
      const entity = contractID ? id(contractID, "contractNum") : id(tokenId, "tokenNum");
      const does = contractID ? { gas: num(gas), data: `0x${Buffer.from(functionParameters).toString("hex")}` } : { allow: id(spender, "accountNum"), amount: BigInt(amount.toString()) };
      const went = await state.evm.send(payer, entity, does);
      clock += 1_234_567_891n;
      keep(body, entity, went ? "SUCCESS" : "CONTRACT_REVERT_EXECUTED");
      return { status: OK.SUCCESS };
    }
    const token = state.tokens.get(id(body.tokenMint.token, "tokenNum"));
    if (!token) return { status: OK.INVALID_TOKEN_ID };
    token.nfts.push(...body.tokenMint.metadata.map((m) => Buffer.from(m)));
    return { status: OK.SUCCESS, serialNumbers: [token.nfts.length] };
  }

  const submit = async (call, done) => {
    const signed = proto.SignedTransaction.decode(proto.Transaction.decode(call.request).signedTransactionBytes);
    const body = proto.TransactionBody.decode(signed.bodyBytes);
    const key = JSON.stringify(body.transactionID);
    if (state.receipts.has(key)) return done(null, answer(proto.TransactionResponse, { nodeTransactionPrecheckCode: OK[state.repeated] }));
    const receipt = await apply(body, signed);
    const refused = receipt.status !== OK.SUCCESS;
    if (!refused) state.receipts.set(key, receipt);
    if (!refused && state.loseAnswers > 0 && state.loseAnswers--) return done({ code: grpc.status.UNAVAILABLE, message: "lost" });
    done(null, answer(proto.TransactionResponse, { nodeTransactionPrecheckCode: refused ? receipt.status : OK.OK }));
  };
  const answer = (type, value) => Buffer.from(type.encode(value).finish());
  const receipts = (call, done) => {
    const q = proto.Query.decode(call.request).transactionGetReceipt;
    const receipt = state.receipts.get(JSON.stringify(q.transactionID)) ?? { status: OK.UNKNOWN };
    done(null, answer(proto.Response, { transactionGetReceipt: { header: { nodeTransactionPrecheckCode: OK.OK }, receipt } }));
  };
  const raw = (path) => ({ path, requestStream: false, responseStream: false, requestSerialize: (x) => x, requestDeserialize: (x) => x, responseSerialize: (x) => x, responseDeserialize: (x) => x });
  const node = new grpc.Server();
  const service = (name, methods) =>
    node.addService(Object.fromEntries(Object.keys(methods).map((m) => [m, raw(`/proto.${name}/${m}`)])), methods);
  service("ConsensusService", { createTopic: submit, submitMessage: submit });
  service("TokenService", { createToken: submit, mintToken: submit });
  service("CryptoService", { getTransactionReceipts: receipts, approveAllowances: submit });
  service("SmartContractService", { contractCallMethod: submit });
  const nodePort = await new Promise((ok, no) =>
    node.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, port) => (e ? no(e) : ok(port))),
  );

  // -------------------------------------------------------------------------------------------- mirror node
  const shown = (hex) => ({ _type: hex.length === 64 ? "ED25519" : "ECDSA_SECP256K1", key: hex });
  const key = (k) => k && shown(Buffer.from(k.ed25519 ?? k.ECDSASecp256k1 ?? []).toString("hex"));
  const show = (m) => ({
    chunk_info: m.chunks ? { number: 1, total: m.chunks } : null,
    consensus_timestamp: m.timestamp,
    message: m.bytes.toString("base64"),
    payer_account_id: m.payer,
    running_hash: m.hash.toString("base64"),
    running_hash_version: 3,
    sequence_number: m.sequence,
    topic_id: m.topic,
  });
  const visible = (topic) => {
    const all = state.topics.get(topic).messages.map((m) => ({ ...m }));
    const lie = state.lie[topic] ?? {};
    if (lie.alter) all[lie.alter - 1].bytes = Buffer.from(lie.to);
    if (lie.reorder) [all[0].bytes, all[1].bytes] = [all[1].bytes, all[0].bytes];
    if (lie.drop) all.splice(lie.drop - 1, 1).length && lie.renumber && all.forEach((m, i) => (m.sequence = i + 1));
    if (lie.lateBy && lie.lateBy--) return all.slice(0, -1);
    return lie.hideAfter === undefined ? all : all.slice(0, lie.hideAfter);
  };
  const routes = [
    [/^\/contracts\/call$/, async (_, __, { from, to, data }) => {
      const { result, refusal } = await state.evm.read({ from, to, data });
      return result ? { result } : { status: 400, _status: { messages: [{ message: "CONTRACT_REVERT_EXECUTED", detail: "", data: refusal }] } };
    }],
    [/^\/accounts\/([\d.]+)\/tokens$/, async ([a], query) => ({ tokens: await state.evm.holds(a, query.get("token.id")) })],
    [/^\/accounts\/([\d.]+)\/allowances\/tokens$/, async ([a], query) => ({ allowances: await state.evm.allows(a, query.get("token.id"), query.get("spender.id")) })],
    [/^\/accounts\/(.+)$/, ([a]) => {
      const own = { account, evm_address: address.toLowerCase(), deleted: false, receiver_sig_required: false, key: shown(publicKey), balance: { balance: state.tinybars }, created_timestamp: `${state.since}.000000001` };
      return [own, ...state.accounts.values()].find((x) => [x.account, x.evm_address].includes(a.toLowerCase())) ?? null;
    }],
    [/^\/network\/exchangerate$/, () => ({ current_rate: RATE })],
    [/^\/network\/nodes$/, () => ({ nodes: state.nodes.map((node_account_id) => ({ node_account_id })) })],
    [/^\/blocks$/, async () => {
      const time = (await state.evm?.now?.()) ?? now();
      return { blocks: [{ timestamp: { from: time, to: time } }] };
    }],
    [/^\/transactions\/([\d.-]+)$/, ([t]) => {
      const transactions = state.transactions.filter((x) => x.transaction_id === t);
      return transactions.length ? { transactions } : null;
    }],
    [/^\/transactions$/, (_, query) => {
      // Like the real one, it looks back 60 days at most, and gives a link to what came before that.
      const end = Number(query.get("timestamp")?.slice(3) ?? Infinity);
      const from = Math.min(end, Math.floor(Number(now()))) - 60 * DAYS;
      const transactions = state.transactions.filter(
        (x) => x.name === query.get("transactiontype") && x.transaction_id.startsWith(`${query.get("account.id")}-`) && x.consensus_timestamp >= from && x.consensus_timestamp < end,
      );
      query.set("timestamp", `lt:${from}.000000000`);
      return { transactions: transactions.reverse(), links: { next: `/api/v1/transactions?${decodeURIComponent(query)}` } };
    }],
    [/^\/topics\/messages\/([\d.]+)$/, ([timestamp]) => {
      const m = [...state.topics.values()].flatMap((t) => t.messages).find((x) => x.timestamp === timestamp);
      return m ? show(m) : null;
    }],
    [/^\/contracts\/(.+)$/, ([a]) => state.findContract?.(a) ?? null],
    [/^\/tokens\/([\d.]+)$/, async ([t]) => {
      const x = state.tokens.get(t);
      return (await state.findToken?.(t)) ?? (x ? { token_id: t, metadata_key: key(x.metadataKey) ?? null } : null);
    }],
    [/^\/tokens\/([\d.]+)\/nfts\/(\d+)$/, ([t, n]) => {
      const metadata = state.tokens.get(t)?.nfts[n - 1];
      return metadata ? { token_id: t, serial_number: Number(n), deleted: false, metadata: metadata.toString("base64") } : null;
    }],
    [/^\/topics\/([\d.]+)$/, ([t]) => {
      const x = state.topics.get(t);
      const custom_fees = { created_timestamp: "0.000000000", fixed_fees: x?.fees ?? [] };
      return x ? { topic_id: t, memo: x.memo, admin_key: key(x.admin), submit_key: key(x.submit), fee_schedule_key: key(x.feeKey ?? null), custom_fees, deleted: Boolean(x.deleted) } : null;
    }],
    [/^\/topics\/([\d.]+)\/messages\/(\d+)$/, ([t, n]) => {
      const m = state.topics.has(t) && visible(t).find((x) => x.sequence === Number(n));
      return m ? show(m) : null;
    }],
    [/^\/topics\/([\d.]+)\/messages$/, ([t], query) => {
      if (!state.topics.has(t)) return null;
      const limit = Math.min(Number(query.get("limit")), 3); // small pages, so that paging is tested
      const after = Number(query.get("sequencenumber")?.slice(3) ?? 0);
      const all = visible(t);
      if ("list" in state.lie) return { messages: state.lie.list, links: { next: null } };
      if (state.lie.endless) return { messages: [], links: { next: `/api/v1/topics/${t}/messages?limit=100&order=asc` } };
      if (query.get("order") === "desc") return { messages: all.slice(-limit).reverse().map(show), links: { next: null } };
      const page = all.filter((m) => m.sequence > after).slice(0, limit);
      const more = page.length && page.at(-1).sequence < (all.at(-1)?.sequence ?? 0);
      const link = `/api/v1/topics/${t}/messages?limit=${limit}&order=asc&sequencenumber=gt:${page.at(-1)?.sequence}`;
      return { messages: page.map(show), links: { next: more ? (state.lie.link ?? link) : null } };
    }],
  ];
  const mirror = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (state.lie.status) return res.writeHead(state.lie.status).end("{}");
    if (state.lie.answer) return res.writeHead(200).end(state.lie.answer);
    let sent = "";
    for await (const part of req) sent += part;
    for (const [pattern, reply] of routes) {
      const m = pattern.exec(url.pathname.replace(/^\/api\/v1/, ""));
      const found = m && (await Promise.resolve(reply(m.slice(1), url.searchParams, sent && JSON.parse(sent))).catch(() => res.destroy()));
      if (res.destroyed) return; // the chain behind it is gone
      const { status = 200, ...body } = found || {};
      if (Object.keys(body).length) return res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    }
    res.writeHead(404).end('{"_status":{"messages":[{"message":"Not found"}]}}');
  });
  await new Promise((ok) => mirror.listen(0, "127.0.0.1", ok));
  return {
    state,
    post,
    node: `127.0.0.1:${nodePort}`,
    mirror: `http://127.0.0.1:${mirror.address().port}`,
    close: () => (node.forceShutdown(), mirror.closeAllConnections(), mirror.close()),
  };
}

/** The admin key that Hedera gives a contract deployed without one: the contract itself. */
export function selfKey(number) {
  const out = [];
  for (let n = number; n; n = Math.floor(n / 128)) out.push((n % 128) + (n > 127 ? 128 : 0));
  return { _type: "ProtobufEncoded", key: Buffer.from([0x0a, out.length + 1, 0x18, ...out]).toString("hex") };
}
export const digest = (b) => createHash("sha256").update(b).digest("hex");
