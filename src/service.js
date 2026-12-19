// Seals texts together: one hash on Hedera stands for all that arrive at the same time. Around that, a service that takes
// the fingerprints of texts over HTTP, for whoever wants to run one for others. It never gets a text, and stores nothing.
import { createLimit, neighbours } from "./limit.js";
import { encodeRecord } from "./records.js";
import { grow } from "./tree.js";
import { Problem, stop } from "./util.js";
import { Unpaid } from "./x402.js";

/**
 * @param o.write writes a message and says where it stands: { sequence, timestamp }
 * @param o.every milliseconds between two messages, and o.first how long the first text after a pause waits for company
 * @param o.most texts in one message
 */
export function createSealer({ write, every = 10_000, first = 1_000, most = 10_000 }) {
  let waiting = [];
  let timer = null;
  let last = -Infinity;

  async function flush() {
    const batch = waiting;
    [waiting, timer, last] = [[], null, Date.now()];
    try {
      const { root, paths } = grow(batch.map((b) => b.leaf));
      const { sequence, timestamp } = await write(encodeRecord("texts", { root }));
      batch.forEach((b, index) => b.done({ sequence, timestamp, index, path: paths[index] }));
    } catch (e) {
      batch.forEach((b) => b.fail(e));
    }
  }

  /** @param leaf 64 hex digits, from `prepareText` */
  return async function seal(leaf) {
    if (waiting.length >= most) stop("too many people are sealing right now: try again in a minute");
    return new Promise((done, fail) => {
      waiting.push({ leaf: Buffer.from(leaf, "hex"), done, fail });
      timer ??= setTimeout(flush, Math.max(first, last + every - Date.now()));
    });
  };
}

/** A short body as JSON, or null. */
async function smallJson(request) {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of request.body ?? []) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > 200) return null;
  }
  try {
    return Object(JSON.parse(text));
  } catch {
    return null;
  }
}

const MOST = 600; // texts a minute from one address, which a whole company can share
const isHash = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/**
 * The service as a function from a web Request to a Response, or to null for a path that isn't its own.
 * @param o.place where its messages go: { network, topic }
 * @param o.till takes a payment for every text. Without it, whoever runs the service pays for all of them
 */
export function createService({ seal, place, till }) {
  const allowed = createLimit(MOST, 60_000);
  return async function handle(request, caller) {
    const { pathname } = new URL(request.url);
    const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };
    if (till) headers["access-control-expose-headers"] = "payment-required, payment-response";
    const reply = (status, body, more) => Response.json(body, { status, headers: { ...headers, ...more } });
    const no = (status, error) => reply(status, { error });
    const bill = (error) => reply(402, { error }, till.bill(request.url, error));

    if (pathname === "/api/health") return reply(200, { ...place, paid: Boolean(till) });
    if (pathname !== "/api/seal") return pathname.startsWith("/api/") ? no(404, "this service does not do that") : null;
    if (request.method === "OPTIONS") {
      const allow = { "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type, payment-signature" };
      return new Response(null, { status: 204, headers: { ...headers, ...allow } });
    }
    if (request.method !== "POST") return no(405, "use POST");
    if (!allowed(neighbours(caller))) return no(429, "too many requests: try again later");
    const { leaf } = (await smallJson(request)) ?? {};
    if (!isHash(leaf)) return no(400, "this is not what the service takes");
    const run = async () => ({ ...place, ...(await seal(leaf)) });
    const payment = request.headers.get("payment-signature");
    try {
      if (!till) return reply(200, await run());
      if (!payment) return bill("every text costs something here");
      const { result, headers } = await till.charge(payment, run);
      return reply(200, result, headers);
    } catch (e) {
      if (e instanceof Unpaid) return bill(e.message);
      return no(503, e instanceof Problem ? e.message : "that did not work: try again");
    }
  };
}
