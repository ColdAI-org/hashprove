// Text seals, for a chat answer or any other text. One hash on Hedera stands for many texts, and each has a private
// receipt. A text seal shows that exactly this text existed at that time. It says nothing about who or which model wrote
// it. So its record and its receipt are kinds of their own, and no check ever calls it a proof.
import { randomBytes } from "node:crypto";
import { checkLink, endpoint, hostOf, isNetwork, network, pageOf, read } from "./hedera.js";
import { decodeRecord } from "./records.js";
import { climb, parsePlace } from "./tree.js";
import { hash32, isEntityId, reject, sha256, stop } from "./util.js";

const LEAF = Buffer.from("\0HashProve/text-v1\0", "latin1");
export const LONGEST = 100_000; // bytes

/** The salt hides the text: without it, anybody could test guesses against the public root. */
const leafOf = (salt, text) => sha256(LEAF, salt, sha256(Buffer.from(text, "utf8")));

/** What to keep (text and salt), and the leaf to hand in. Nobody can read anything from the leaf. */
export function prepareText(text) {
  if (typeof text !== "string" || !text.trim()) stop("there is no text to seal");
  if (!text.isWellFormed()) stop("this text holds half a character, so it cannot be sealed");
  if (Buffer.byteLength(text) > LONGEST) stop(`a text can have ${LONGEST.toLocaleString("en-US")} bytes at most`);
  const salt = randomBytes(32);
  return { text, salt: salt.toString("hex"), leaf: leafOf(salt, text).toString("hex") };
}

/** The receipt for a kept text. `hashscan` is for people: it opens the page of this one seal. */
export const textReceipt = ({ text, salt }, { network, topic, sequence, timestamp, index, path }) => {
  const place = { network, topic, sequence, hashscan: pageOf(network, timestamp) };
  return Buffer.from(JSON.stringify({ hashprove: "text-receipt-v1", ...place, text, salt, index, path }, null, 2) + "\n");
};

/** Works out which root a receipt leads to. */
export function parseTextReceipt(bytes) {
  const what = "a HashProve receipt for a text";
  const r = parsePlace(bytes, "text-receipt-v1", what);
  if (typeof r.text !== "string" || !r.text.isWellFormed()) reject(`this is not ${what}`);
  if (!isNetwork(r.network)) reject("this receipt names no network that this package knows");
  if (!isEntityId(r.topic) || !Number.isSafeInteger(r.sequence) || r.sequence < 1) reject("this receipt names no message");
  const { text, network, topic, sequence, hashscan } = r;
  const salt = Buffer.from(hash32(r.salt, "the receipt's salt"), "hex");
  return { text, network, topic, sequence, hashscan, root: climb(leafOf(salt, text), r) };
}

/** Since when a text exists. The time is Hedera's own, so it does not matter who wrote the message. */
export async function checkText(bytes, { mirrors = [] } = {}) {
  const { root, ...receipt } = parseTextReceipt(bytes);
  const { network: name, topic, sequence } = receipt;
  const net = network(name, mirrors);
  const pick = (a) => [a.topic_id, a.sequence_number, a.consensus_timestamp, a.message];
  const m = await read(net, `/api/v1/topics/${topic}/messages/${sequence}`, pick);
  if (!m) stop(`${name} shows no message ${sequence} in ${topic}`);
  const record = decodeRecord({ bytes: Buffer.from(m.message, "base64"), sequence, timestamp: m.consensus_timestamp });
  if (record?.op !== "texts") reject(`message ${sequence} of ${topic} is no seal for texts`);
  if (record.root !== root) reject("the text or its receipt was changed: they do not lead to the hash on Hedera");
  checkLink(receipt, m.consensus_timestamp);
  const hashscan = pageOf(name, m.consensus_timestamp);
  return { ...receipt, hashscan, timestamp: m.consensus_timestamp, mirrors: net.mirrors.map(hostOf) };
}

/** A service that somebody runs for others, or nothing. The project itself runs none. */
export const serviceOf = (url) => url || process.env.HASHPROVE_SERVICE || undefined;

/**
 * Asks a service for a seal. Nobody has to take its word: what it says it did gets checked on Hedera.
 * @param pay takes the service's bill, if it sends one, and returns a signed payment. Without it, nothing is ever paid
 */
async function askService(body, service, pay) {
  const base = endpoint(service, "the service");
  async function ask(payment) {
    const headers = { "content-type": "application/json", ...payment };
    const signal = AbortSignal.timeout(90_000);
    try {
      const res = await fetch(`${base}/api/seal`, { method: "POST", headers, body: JSON.stringify(body), redirect: "error", signal });
      return { res, answer: await res.json() };
    } catch (e) {
      return stop(`${hostOf(base)} gave no usable answer: ${e.cause?.code ?? e.message}`);
    }
  }
  let { res, answer } = await ask();
  const bill = res.status === 402 && res.headers.get("payment-required");
  if (bill && pay) ({ res, answer } = await ask({ "payment-signature": await pay(bill) }));
  if (res.ok && answer) return answer;
  const hint = bill && !pay ? ". To pay, add --pay hbar or --pay usdc" : "";
  return stop(`${hostOf(base)} refused: ${answer?.error ?? res.status}${hint}`);
}

/** Hands in a text's fingerprint, never the text. Returns the receipt, which still has to be checked. */
export async function requestSeal(text, service, pay) {
  const kept = prepareText(text);
  const bytes = textReceipt(kept, await askService({ leaf: kept.leaf }, service, pay));
  parseTextReceipt(bytes); // stops here if the answer makes no sense
  return bytes;
}
