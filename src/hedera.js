// Reading Hedera through a mirror node, without taking its word for the order or content of messages.
import { createHash } from "node:crypto";
import { Problem, isEntityId, reject, sleep, stop } from "./util.js";

const hosted = (name, chainId) => ({
  name,
  chainId,
  mirror: `https://${name}.mirrornode.hedera.com`,
  rpc: `https://${name}.hashio.io/api`,
  explorer: `https://hashscan.io/${name}`,
});
const NETWORKS = {
  mainnet: hosted("mainnet", 295),
  testnet: hosted("testnet", 296),
  // The ports of a Hiero network on this computer.
  local: {
    name: "local",
    chainId: 298,
    mirror: "http://127.0.0.1:5551",
    rpc: "http://127.0.0.1:7546",
    node: "127.0.0.1:50211",
  },
};

export function endpoint(text, what) {
  const u = URL.canParse(text) ? new URL(text) : stop(`${what} is not a URL: ${text}`);
  const here = ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(here && u.protocol === "http:")) stop(`${what} must use https: ${text}`);
  return text.replace(/\/+$/, "");
}

export const isNetwork = (name) => typeof name === "string" && Object.hasOwn(NETWORKS, name);

/** HashScan's page for one entry of the ledger, found by its time. It shows nothing else from the same log. */
export const pageOf = (name, timestamp) =>
  NETWORKS[name]?.explorer && /^\d+\.\d{9}$/.test(timestamp) ? `${NETWORKS[name].explorer}/transaction/${timestamp}` : undefined;

/** People follow the link in a receipt, so it has to lead to the seal and nowhere else. Older receipts have no link. */
export function checkLink({ network, hashscan }, timestamp) {
  if (hashscan !== undefined && hashscan !== pageOf(network, timestamp)) reject("the link in this receipt was changed: it does not lead to the seal on HashScan");
}

/** @param mirrors mirror nodes to use in place of the public one. Those after the first must all show the same. */
export function network(name, mirrors = []) {
  const n = isNetwork(name) ? { ...NETWORKS[name] } : stop(`unknown network: ${name}`);
  n.mirrors = (mirrors.length ? mirrors : [process.env.HASHPROVE_MIRROR || n.mirror]).map((m) =>
    endpoint(m, "the mirror node"),
  );
  n.rpc = endpoint(process.env.HASHPROVE_RPC || n.rpc, "the JSON-RPC relay");
  if (n.node) n.node = process.env.HASHPROVE_NODE || n.node;
  return n;
}

export const hostOf = (base) => new URL(base).host;

async function request(base, path) {
  const host = hostOf(base);
  for (let attempt = 1, trouble; ; attempt++) {
    try {
      const res = await fetch(base + path, { redirect: "error", signal: AbortSignal.timeout(20_000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      trouble = `it answered ${res.status}`;
      if (res.status < 500 && res.status !== 429) stop(`${host} refused ${path}: ${trouble}`);
    } catch (e) {
      if (e instanceof Problem) throw e;
      trouble = e instanceof SyntaxError ? "its answer is not JSON" : e.cause?.code ?? e.message;
    }
    if (attempt === 4) stop(`could not read ${host}: ${trouble}`);
    await sleep(300 * 2 ** attempt);
  }
}

/** Asks again for a few seconds, because one mirror node can be that much behind another. */
async function patiently(ask) {
  for (let tries = 1; ; tries++) {
    const answer = await ask();
    if (answer || tries === 5) return answer;
    await sleep(1500);
  }
}

/** What the first mirror node answers. With `pick`, all the others must say the same about the parts that it picks. */
export async function read(net, path, pick) {
  if (!pick) return request(net.mirrors[0], path);
  let answers, odd;
  const agreed = await patiently(async () => {
    answers = await Promise.all(net.mirrors.map((base) => request(base, path)));
    const parts = answers.map((a) => JSON.stringify(a && pick(a)));
    odd = parts.findIndex((p) => p !== parts[0]);
    return odd < 0;
  });
  if (agreed) return answers[0];
  const [ours, theirs] = [net.mirrors[0], net.mirrors[odd]].map(hostOf);
  return stop(`${theirs} says something else about ${path.slice("/api/v1/".length)}, and we were shown what ${ours} says: try again`);
}

/** What one HBAR is worth in dollars, by Hedera's own exchange rate. */
export async function hbarPrice(net) {
  const rate = (await read(net, "/api/v1/network/exchangerate"))?.current_rate;
  const price = rate?.cent_equivalent / rate?.hbar_equivalent / 100;
  return price > 0 ? price : stop("the mirror node gave no exchange rate");
}

/** Waits until the mirror node knows what was just created. */
export async function listed(net, path) {
  for (let tries = 0; tries < 20 && !(await read(net, `/api/v1/${path}`)); tries++) await sleep(1500);
}

const MOST_PAGES = 10_000;
/** Every page of a list. The next link comes from the server, so it may name a path there and nothing else. */
async function* pages(base, path, key) {
  let next = path;
  for (let n = 1; next; n++) {
    const page = (await request(base, next)) ?? {};
    const items = page[key] ?? [];
    if (!Array.isArray(items) || items.some((item) => !item || typeof item !== "object")) {
      stop("the mirror node sent something that is not a list of entries");
    }
    yield items;
    next = page.links?.next;
    if (next && (!items.length || n === MOST_PAGES)) stop("the mirror node sent a list without an end");
    if (next && !/^\/api\/v1\/[\w./?&=:%-]*$/.test(next)) stop("the mirror node sent a link to somewhere else");
  }
}

// The node hashes a Java object stream: byte[48], 76 bytes of numbers, byte[48]. These are Java's markers between.
const HEAD = Buffer.from("aced0005757200025b42acf317f8060854e0020000787000000030", "hex");
const NUMBERS = Buffer.from("774c", "hex");
const BACK = Buffer.from("7571007e000000000030", "hex");
const sha384 = (...parts) => {
  const h = createHash("sha384");
  for (const p of parts) h.update(p);
  return h.digest();
};

/** A topic's running hash after a message (version 3), as ConsensusSubmitMessageHandler computes it. */
export function runningHash(previous, { topic, sequence, timestamp, payer, bytes }) {
  const n = Buffer.alloc(76);
  const [seconds, nanos] = timestamp.split(".");
  const longs = [3, ...payer.split("."), ...topic.split("."), seconds].map(BigInt);
  longs.forEach((v, i) => n.writeBigInt64BE(v, 8 * i));
  n.writeInt32BE(Number(nanos), 64);
  n.writeBigInt64BE(BigInt(sequence), 68);
  return sha384(HEAD, previous, NUMBERS, n, BACK, sha384(bytes));
}

const ABOUT = (t) => [t.memo, t.admin_key, t.submit_key, t.deleted, t.custom_fees?.fixed_fees ?? [], t.fee_schedule_key];
const rulesOf = (info) => ({
  permanent: info.admin_key === null && info.deleted === false,
  guarded: Boolean(info.submit_key),
  priced: Boolean(info.custom_fees?.fixed_fees?.length || info.fee_schedule_key), // or could be, whenever its key holder likes
});

/** Who can do what with a topic, without its messages. `writer`: the one key that can write to it. Null: no such topic. */
export async function topicRules(net, topic) {
  const info = isEntityId(topic) ? await read(net, `/api/v1/topics/${topic}`, ABOUT) : null;
  return info && { writer: info.submit_key?.key, ...rulesOf(info) };
}

/**
 * A topic's whole history. Recomputes the running hash from message 1, so a mirror node cannot change, drop or
 * reorder a message. One alone could still invent a topic or hide its newest messages, so every further one must show
 * the same topic, and the same last message under the same running hash.
 */
export async function history(net, topic) {
  if (!isEntityId(topic)) stop(`not a topic ID: ${topic}`);
  const path = `/api/v1/topics/${topic}`;
  const info = (await read(net, path, ABOUT)) ?? stop(`${net.name} has no topic ${topic}`);
  const [first, ...others] = net.mirrors;
  // The others say first where the topic ends, so that a message that arrives while we read raises no alarm.
  const newest = async (base) => (await request(base, `${path}/messages?limit=1&order=desc`))?.messages?.[0]?.sequence_number ?? 0;
  const ends = await Promise.all(others.map(newest));
  const messages = [];
  let hash = Buffer.alloc(48);
  let ahead;
  const whole = await patiently(async () => {
    const rest = messages.length ? `&sequencenumber=gt:${messages.length}` : "";
    for await (const page of pages(first, `${path}/messages?limit=100&order=asc${rest}`, "messages")) {
      for (const m of page) {
        const message = {
          topic,
          sequence: messages.length + 1,
          timestamp: String(m.consensus_timestamp),
          payer: String(m.payer_account_id),
          bytes: Buffer.from(String(m.message), "base64"),
        };
        const shape = /^\d{1,12}\.\d{9}$/.test(message.timestamp) && isEntityId(message.payer);
        if (m.sequence_number !== message.sequence || !shape) reject(`the mirror node's list of ${topic} has a gap`);
        hash = runningHash(hash, message);
        if (hash.toString("base64") !== m.running_hash) {
          reject(`message ${message.sequence} of ${topic} does not match the topic's running hash`);
        }
        messages.push({ ...message, runningHash: hash.toString("hex") });
      }
    }
    ahead = ends.findIndex((end) => end > messages.length);
    return ahead < 0;
  });
  const ours = messages.length;
  if (!whole) stop(`${hostOf(others[ahead])} knows ${ends[ahead]} messages of ${topic}, and we were shown ${ours}: try again`);
  for (const base of ours ? others : []) {
    const last = await patiently(() => request(base, `${path}/messages/${ours}`));
    if (!last?.running_hash) stop(`${hostOf(base)} does not show message ${ours} of ${topic}, and we were shown it: try again`);
    if (last.running_hash !== hash.toString("base64")) reject(`${hostOf(base)} has another history of ${topic}`);
  }
  return {
    topic,
    network: net.name,
    memo: String(info.memo ?? ""),
    ...rulesOf(info),
    messages,
  };
}
