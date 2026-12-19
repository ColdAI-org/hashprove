// A mirror node in memory. The project's code and the browser build both read Hedera through fetch, so both can ask it.
import { runningHash } from "../../src/hedera.js";

const PAGE = 3; // small, so that the tests turn pages

export class Mirror {
  topics = new Map();
  nfts = new Map();
  tokens = new Map();
  /** Set this to lie: it gets the path and the honest answer, and returns what goes out. */
  lie = (path, answer) => answer;

  /** @param messages texts, or { text, payer } */
  topic(id, messages, { memo = "", admin_key = null, submit_key = { key: "ab" } } = {}) {
    let hash = Buffer.alloc(48);
    const list = messages.map((m, i) => {
      const { text = m, payer = "0.0.1001" } = m;
      const bytes = Buffer.from(text);
      const message = { topic: id, sequence: i + 1, timestamp: `${1_800_000_000 + i}.000000007`, payer, bytes };
      hash = runningHash(hash, message);
      return {
        chunk_info: null,
        consensus_timestamp: message.timestamp,
        message: bytes.toString("base64"),
        payer_account_id: payer,
        running_hash: hash.toString("base64"),
        sequence_number: i + 1,
        topic_id: id,
      };
    });
    this.topics.set(id, { info: { topic_id: id, memo, admin_key, submit_key, deleted: false }, list });
    return id;
  }

  answer(path) {
    const { pathname, searchParams } = new URL(path, "http://mirror");
    const [, id, messages] = /^\/api\/v1\/topics\/([\d.]+)(\/messages)?$/.exec(pathname) ?? [];
    if (id && !this.topics.has(id)) return null;
    if (id && !messages) return this.topics.get(id).info;
    if (id) {
      const { list } = this.topics.get(id);
      if (searchParams.get("order") === "desc") return { messages: list.toReversed().slice(0, Number(searchParams.get("limit"))) };
      const after = Number(searchParams.get("after") ?? 0);
      const next = after + PAGE < list.length ? `${pathname}?limit=100&order=asc&after=${after + PAGE}` : null;
      return { messages: list.slice(after, after + PAGE), links: { next } };
    }
    const [, one, number] = /^\/api\/v1\/topics\/([\d.]+)\/messages\/(\d+)$/.exec(pathname) ?? [];
    if (one) return this.topics.get(one)?.list[number - 1] ?? null;
    const [, token] = /^\/api\/v1\/tokens\/([\d.]+(?:\/nfts\/\d+)?)$/.exec(pathname) ?? [];
    return this.nfts.get(token) ?? this.tokens.get(token) ?? null;
  }

  fetch = async (url) => {
    const path = url.replace(/^https:\/\/(mainnet|testnet)\.mirrornode\.hedera\.com(?=\/)/, "");
    if (!path.startsWith("/")) throw new Error(`nobody may ask ${url}`);
    const answer = this.lie(path, structuredClone(this.answer(path)));
    return answer ? Response.json(answer) : new Response("{}", { status: 404 });
  };
}
