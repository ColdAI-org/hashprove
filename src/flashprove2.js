// FlashProve 2: one proof for a whole batch of replies. Anthropic's own verifier checks it on this computer.
// docs/FLASHPROVE2.md fixes every byte that is hashed here.
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isNetwork } from "./hedera.js";
import { climb, grow, parsePlace } from "./tree.js";
import { hash32, isEntityId, readFile, reject, sha256, stop } from "./util.js";
// A static import, so that the hosted server, which has no files to read, has the plans too.
import PLANS from "../vendor/flashprove2/plans.json" with { type: "json" };

const VENDOR = new URL("../vendor/flashprove2/", import.meta.url);
/** Of Anthropic's verifier in FlashProve 0.20.0. Their file SUMS has it too. */
const VERIFIER_SHA256 = "ec76ef484c4de279191b31f49f9678c2a7a3ee68b5b1dda98920ef81ef9b01fb";

const raw = (digest, what) => Buffer.from(hash32(digest, what), "hex");
const isZero = (bytes) => bytes.every((x) => x === 0);

// ------------------------------------------------------------------------------------------------ digests

/** FlashProve's digest of a file, the one that its tools print. */
export function fileDigest(bytes) {
  const h = createHash("blake2b512").update(bytes);
  // FlashProve keeps files that end like this apart from its proofs of work.
  if (bytes.length % 2 && bytes.at(-1) === 0x40) h.update(Buffer.alloc(41)).update(Buffer.of(0x40));
  return h.digest("hex").slice(0, 64);
}

/** A model's commitment, as it stands in model records, in contracts and in public values. */
export const modelOf = ({ plan, weights, safeguard }) =>
  sha256(
    "HashProve/flashprove2-model/v1\0",
    raw(plan, "the plan"),
    raw(weights, "the commitment to the weights"),
    raw(safeguard, "the commitment to the safeguard"),
  ).toString("hex");

const NO_PLACES = "0".repeat(64);
const batchHash = (model, proof, places = NO_PLACES) =>
  sha256("HashProve/flashprove2-batch/v1\0", raw(model, "the model"), raw(proof), raw(places)).toString("hex");

/** A batch's input hash. It names the proof, and not the replies that somebody opens, so a batch counts once. */
export function batchOf(model, proof, layout) {
  // FlashProve's proof doesn't cover these bytes. A copy with others there would count as another batch.
  if (proof.length <= 66 || !isZero(proof.subarray(0, 2)) || !isZero(proof.subarray(34, 66))) {
    reject("this is not the proof of a FlashProve 2 batch");
  }
  return batchHash(model, fileDigest(proof), layout?.length ? fileDigest(layout) : NO_PLACES);
}

const TOY = "this is Anthropic's toy, which proves nothing about any model";

/** What a plan is for. Only plans in Anthropic's list count, and their toy only for somebody who asks for it. */
function listed(digest, toys) {
  if (!Object.hasOwn(PLANS, digest)) {
    reject(
      `the plan ${digest} is not in Anthropic's list for FlashProve 0.20.0. ` +
        "Whoever writes a plan of their own can have anything accepted, so a proof under it says nothing",
    );
  }
  const { name, room, toy = false } = PLANS[digest];
  if (toy && !toys) reject(TOY);
  return {
    toy,
    name: room ? `${name} ${room}` : name,
    packed: name.includes("packed"),
    spec: room ? `kit/${room.replace(/-total$/, "")}.spec` : "kit/spec",
  };
}

// ------------------------------------------------------------------------------------------------ requests

const isU32 = (x) => Number.isInteger(x) && x >= 0 && x < 2 ** 32;

/** One of the customer's own requests with its reply, in token numbers. `what` is its name in messages. */
function ownRequest(r, what) {
  if (r === null || typeof r !== "object") stop(`${what} is not a JSON object`);
  const odd = ["cut", "unlisted", "ending", "piece"].find((key) => Object.hasOwn(r, key));
  if (odd) stop(`${what} has the key "${odd}", which HashProve can't open. It works out by itself how a reply ends`);
  if (r.stops == null) stop(`${what} has no "stops", the tokens that end a reply. Write [] if there are none`);
  const tokens = (key, list = r[key]) =>
    Array.isArray(list) && list.every(isU32) ? list : stop(`the "${key}" of ${what} must be token numbers`);
  const text = (key) => (tokens(key).length ? r[key] : stop(`the "${key}" of ${what} is empty`));
  const marks = (list) => [...new Set(list)].sort((a, b) => a - b);
  const number = (key, sound) => (sound(r[key]) ? r[key] : stop(`the "${key}" of ${what} must be a whole number`));
  const own = {
    prompt: text("prompt"),
    reply: text("reply"),
    seed: /^[0-9a-f]{64}$/.test(r.seed) ? r.seed : stop(`the "seed" of ${what} must be 64 small hex digits`),
    temperature: number("temperature", isU32),
    stops: marks(tokens("stops")),
    closed: marks(tokens("closed", r.closed ?? [])),
    limit: r.limit == null ? null : number("limit", Number.isSafeInteger),
    number: r.number == null ? null : number("number", isU32),
  };
  if (own.limit !== null && own.reply.length > own.limit) stop(`the reply of ${what} is longer than its own "limit"`);
  return own;
}

const linesOf = (bytes) => Buffer.from(bytes).toString("utf8").split("\n").filter((line) => line.trim());

/** The customer's file of requests, as FlashProve's tools write it: one JSON object a line, each with its reply. */
export function parseRequests(bytes) {
  return linesOf(bytes).map((line, i) => {
    let r;
    try {
      r = JSON.parse(line);
    } catch {
      stop(`request ${i + 1} is not a JSON object on one line`);
    }
    return ownRequest(r, `request ${i + 1}`);
  });
}

/** What a class says about a reply of m tokens: how far it is from the model's own choices. With G = 0 it is exact. */
function scoreOf(kind, m) {
  return {
    G: Math.min(2816 * m, (m + 128) * [0, 4, 8, 16, 32, 64, 2816][kind % 7]),
    K: Math.min(m, [0, 1 + Math.floor(m / 1024), m][Math.floor(kind / 7) % 3]),
    E: Math.floor(kind / 21) % 2,
  };
}

const PIECE = "f".repeat(64); // the seed that marks a piece of a longer text

/** FlashProve's rule for one reply: proved/src/reading.rs, with the ending read as in proved/bin/main.rs. */
function passes({ prompt, reply, seed, temperature, stops, closed, limit }, { G, E }) {
  const m = reply.length;
  const last = reply.at(-1);
  const finished = stops.includes(last);
  const shut = closed.includes(last);
  // No honest reply goes on behind a token that ends it, or closes a channel with more than one token.
  if ((shut && m > 1) || reply.slice(0, -1).some((t) => stops.includes(t) || closed.includes(t))) return false;
  // A whole reply ends by itself, or at the length that was asked for.
  if (!finished && (shut || limit === null || m < limit)) return false;
  if (seed === PIECE) return false;
  if (G === 0) return true;
  // FlashProve has bars for these lengths and temperatures alone, and a very short reply says too little.
  const barred = prompt.length + m <= 2 ** 18 + 1 && (temperature === 0 || temperature === 256) && G < 2816 * m;
  const confirmed = !finished || (m > 1 && E === 1);
  const factor = [1, 2, 4, 8, 16].find((f) => G <= 4 * Math.min(704 * m, (m + 128) * f)) ?? 32;
  const telling = m >= 64 || (prompt.length <= 1024 && (m + 128) * factor <= 24 * m);
  return barred && confirmed && telling;
}

/** The same words as in a bundle. */
function verdictOf(toy, replies) {
  if (toy) return "NOT A VERIFICATION";
  if (!replies.every((r) => r.passed)) return "NO";
  return replies.every((r) => r.exact) ? "YES" : "WITHIN LIMITS";
}

/**
 * What checked replies mean for their customer. Rejects what doesn't count.
 *
 * @param r from verifyBatch, or from openReply once its root and model are the bundle's
 * @returns in words, what the proof `covers` and what is `missing`
 */
export function decide({ accepted = true, said, verdict, replies }, { allowWithinLimits = false } = {}) {
  if (!accepted) {
    reject(`Anthropic's verifier says ${said}. Either the proof is bad, or it was made for other requests than these`);
  }
  const n = replies.length;
  const odd = replies.flatMap(({ tokens, score: { G, K, E }, passed, exact }, i) =>
    (verdict === "NO" ? passed : exact) ? [] : `${n === 1 ? "your reply" : `request ${i + 1}`} (${tokens} tokens, score ${G} ${K} ${E})`,
  );
  const which = odd.slice(0, 5).join(", ") + (odd.length > 5 ? ` and ${odd.length - 5} more` : "");
  const reasons = {
    "NOT A VERIFICATION": TOY,
    NO: `FlashProve's rule is not met by ${which}. This accuses nobody: a reply may be cut short`,
    "WITHIN LIMITS": `close to what the model gives, and not exactly it: ${which}. --allow-within-limits takes that as evidence`,
  };
  const counts = verdict === "YES" || (allowWithinLimits && verdict === "WITHIN LIMITS");
  if (!counts) reject(`the verdict is ${verdict}: ${reasons[verdict]}`);

  const exact = n - odd.length;
  let like = "exactly what the model gives";
  const missing = [];
  if (odd.length) {
    like = exact ? `${exact} ${like}, ${odd.length} close to it` : "close to what the model gives";
    missing.push("evidence and not proof, because scores are above 0");
    if (n < 30) missing.push(`${n === 1 ? "one reply is" : `${n} replies are`} too few to judge`);
    else missing.push("FlashProve's rule for groups of replies is not checked");
  }
  if (replies.some((r) => r.temperature > 0)) missing.push("who picked the seed is not checked");
  const tokens = replies.reduce((sum, r) => sum + r.tokens, 0);
  return { covers: `your ${n === 1 ? "reply" : `${n} replies`}, ${tokens} tokens: ${like}`, missing };
}

// ------------------------------------------------------------------------------------------------ a reply behind a bundle

const u32 = (x) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(x);
  return b;
};
const u64 = (x) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(x));
  return b;
};
const NO_LIMIT = 2n ** 64n - 1n;
const counted = (bytes) => Buffer.concat([u32(bytes.length), bytes]);
const tokenList = (tokens) => Buffer.concat([u32(tokens.length), ...tokens.map(u32)]);
const isHex = (text) => typeof text === "string" && text.length % 2 === 0 && /^[0-9a-f]*$/.test(text);

/** The file that a provider sends to a customer for each reply, beside the bundle. */
export function parseReply(bytes) {
  const what = "a HashProve file for a FlashProve 2 reply";
  const r = parsePlace(bytes, "flashprove2-reply-v1", what);
  const sound =
    Number.isInteger(r.class) &&
    r.class >= 0 &&
    r.class < 42 &&
    Number.isSafeInteger(r.bits) &&
    r.bits >= 0 &&
    isHex(r.receipt) &&
    isHex(r.opening);
  if (!sound) reject(`this is not ${what}`);
  const receipt = Buffer.from(r.receipt, "hex");
  if (receipt.length < 185 || !isZero(receipt.subarray(165, 185))) reject("the receipt of this reply is malformed");
  // `passed` is only the provider's word, and stays behind. openReply works it out.
  const { plan, weights, safeguard, index, path, bits } = r;
  const opening = Buffer.from(r.opening, "hex");
  return { plan, weights, safeguard, index, path, slot: receipt.readUInt32LE(1), class: r.class, bits, receipt, opening };
}

/**
 * What a bundle says about one reply, if its output hash is `root` and its commitment is `model`. Compare both first:
 * without that, nothing here is proven. Other replies behind the bundle don't change this `verdict`.
 *
 * @param file from parseReply
 * @param request the customer's own, from parseRequests
 * @returns `root`, `model`, `verdict`, and `replies` with this one reply, as from verifyBatch
 */
export function openReply(file, request, { toys = false } = {}) {
  const { toy } = listed(hash32(file.plan, "the plan"), toys);
  const r = ownRequest(request, "the request");
  if (r.number !== null && r.number !== file.slot) {
    reject(`this file is for number ${file.slot} of the batch, and the request is number ${r.number}`);
  }
  const score = scoreOf(file.class, r.reply.length);
  const passed = passes(r, score);
  const leaf = sha256(
    "\0HashProve/flashprove2-reply/v1\0",
    u32(file.slot),
    u32(file.class),
    Buffer.of(passed ? 1 : 0),
    u64(file.bits),
    raw(r.seed),
    u32(r.temperature),
    tokenList(r.prompt),
    tokenList(r.reply),
    tokenList(r.stops),
    tokenList(r.closed),
    u64(r.limit ?? NO_LIMIT),
    counted(file.receipt),
    counted(file.opening),
  );
  const { slot, bits } = file;
  const exact = passed && score.G === 0;
  const replies = [{ slot, tokens: r.reply.length, score, passed, exact, bits, temperature: r.temperature }];
  return { root: climb(leaf, file), model: modelOf(file), verdict: verdictOf(toy, replies), replies };
}

// ------------------------------------------------------------------------------------------------ a batch

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The plans in a batch's folder, each beside the verifier's programs for it. */
function plansIn(folder) {
  let names = [];
  try {
    names = readdirSync(join(folder, "proved"));
  } catch {}
  const found = names.map((name) => join(folder, "proved", name)).filter((at) => isFile(join(at, "plan")));
  return found.map((at) => ({ at, plan: fileDigest(readFile(join(at, "plan"), "plan")) }));
}

/** The model that a batch's folder is about, by the folder's own word. Enough for its provider, and for nobody else. */
export function modelIn(folder) {
  const path = join(folder, "ids");
  let ids;
  const text = readFile(path, "file of commitments").toString("utf8");
  try {
    ids = JSON.parse(text);
  } catch {
    stop(`${path} is not JSON`);
  }
  const plans = new Set(plansIn(folder).map((x) => x.plan));
  if (plans.size !== 1) stop(`${join(folder, "proved")} must hold the programs of one plan, and holds ${plans.size}`);
  return {
    plan: [...plans][0],
    weights: hash32(ids?.weights, `"weights" in ${path}`),
    safeguard: hash32(ids?.safeguard, `"safeguard" in ${path}`),
  };
}

/**
 * Checks a folder by its own word, as its provider does before a seal. It says nothing about which replies pass: that
 * needs the customers' own requests.
 *
 * @returns what sealBatches takes, and the `model` to put on record
 */
export async function ownBatch(folder, { toys } = {}) {
  const requests = jsonLines(readFile(join(folder, "receipts"), "receipts")).map((r) => ({ ...r, stops: [] }));
  const r = await verifyBatch({ folder, requests, ...modelIn(folder), toys });
  if (!r.accepted) reject(`${folder}: Anthropic's verifier says ${r.said}`);
  const { plan, weights, safeguard, model, batch } = r;
  return { plan, weights, safeguard, model, batch };
}

/** The words of a call of Anthropic's verifier, and where the files are that they name. */
function callFor(folder, { plan, weights, safeguard }, { toy, name, packed, spec }) {
  const programs = plansIn(folder).find((x) => x.plan === plan)?.at;
  if (!programs) stop(`${join(folder, "proved")} lacks the verifier's programs for the plan ${name}`);
  const files = new Map();
  const words = ["verify", "programs", `plan=${plan}`, `id=${weights}`, `gid=${safeguard}`, ...(toy ? ["toy=yes"] : [])];
  for (const file of ["plan", "weights.program", "safeguard.program", "batch.program"]) {
    files.set(`programs/${file}`, join(programs, file));
  }
  const take = (word, file, needed = true) => {
    const path = join(folder, file);
    if (isFile(path)) {
      files.set(file, path);
      words.push(`${word}=${file}`);
    } else if (needed) stop(`${folder} lacks the file ${file}`);
  };
  take("spec", spec); // One commitment can serve two functions. The spec says which one the plan is for.
  take("weights", "keep/weights.proof");
  take("names", "keep/weights.names");
  take("linked", "keep/weights.link", false);
  take("gweights", "keep/safeguard.proof");
  take("gnames", "keep/safeguard.names");
  take("glinked", "keep/safeguard.link", false);
  take("batch", "proof");
  take("packed", "layout", packed);
  take("receipts", "receipts");
  return { words, files };
}

/** A provider's receipts. Anthropic's verifier refuses unreadable ones in its own words. */
const jsonLines = (bytes) =>
  linesOf(bytes).map((line) => {
    try {
      return JSON.parse(line) ?? {};
    } catch {
      return {};
    }
  });

/** The number of each request in the batch. The provider's receipts have it, and FlashProve's request files don't. */
function numbersOf(requests, receipts) {
  const theirs = jsonLines(receipts);
  const text = ({ prompt, reply, seed, temperature }) => JSON.stringify([prompt, reply, seed, temperature]);
  const byText = Map.groupBy(theirs, text);
  const numbered = (n) => theirs.find((x) => x.number === n);
  const found = requests.map((r) => (r.number === null ? byText.get(text(r))?.shift() : numbered(r.number)));
  const lacking = found.indexOf(undefined);
  // Receipts for other texts, or without any, are taken in the order of the requests, as Anthropic's client does.
  const inOrder = theirs.length === requests.length && requests.every((r) => r.number === null);
  if (lacking >= 0 && !inOrder) stop(`request ${lacking + 1} has no receipt in this batch`);
  return (lacking < 0 ? found : theirs).map((x, i) => (isU32(x.number) ? x.number : i));
}

const SLOT = /^slot (\d+): YES, m (\d+), G (\d+), K (\d+), E ([01]), (passed|NOT PASSED)(?:, with the seed .*)?, bits (\d+)$/;

/** The reply that a line of the verifier is about. Nothing for other lines. */
function replyIn(line) {
  const m = SLOT.exec(line);
  if (!m) return [];
  const [slot, tokens, G, K, E] = m.slice(1, 6).map(Number);
  const passed = m[6] === "passed";
  return { slot, tokens, score: { G, K, E }, passed, exact: passed && G === 0, bits: Number(m[7]) };
}

/**
 * Checks a batch with Anthropic's verifier. Throws a Problem if it can't be checked, which says nothing about the proof.
 *
 * @param o.folder the batch, with the names that docs/FLASHPROVE2.md gives
 * @param o.plan, o.weights, o.safeguard the model. Never take it from the party that sent the proof
 * @param o.requests the customer's own, from parseRequests
 * @param o.toys take Anthropic's toy as well. Its verdict is always NOT A VERIFICATION
 * @returns `accepted`, and what Anthropic's verifier `said`. If it accepts the proof, also the `verdict`, the `batch`'s
 *          hash and the `replies`, in the order of the requests
 */
export async function verifyBatch({ folder, plan, weights, safeguard, requests, toys = false }) {
  const pins = {
    plan: hash32(plan, "the plan"),
    weights: hash32(weights, "the commitment to the weights"),
    safeguard: hash32(safeguard, "the commitment to the safeguard"),
  };
  const kind = listed(pins.plan, toys);
  const verifier = readFile(new URL("fv.wasm", VENDOR), "verifier");
  if (sha256(verifier).toString("hex") !== VERIFIER_SHA256) {
    stop("the file fv.wasm is not the verifier that Anthropic published. Install hashprove again");
  }
  if (!requests.length) stop("there is no request to check");
  const own = requests.map((r, i) => ownRequest(r, `request ${i + 1}`));

  const { words, files } = callFor(folder, pins, kind);
  const numbers = numbersOf(own, readFile(files.get("receipts"), "receipts"));
  const lines = own.map(({ limit, ...r }, i) => JSON.stringify({ ...r, ...(limit !== null && { limit }), number: numbers[i] }));
  files.set("requests", new TextEncoder().encode(lines.join("\n")));
  const { ask } = await import(new URL("run.mjs", VENDOR).href);
  const answer = await ask(verifier, [...words, "requests=requests"], files);

  const said = answer.lines.findLast(Boolean) ?? "nothing";
  const result = { accepted: false, said, toy: kind.toy, name: kind.name, ...pins, model: modelOf(pins) };
  if (answer.code === 1 && said.startsWith("NO: ")) return result;
  const yes = (kind.toy ? [4, 5] : [0, 2]).includes(answer.code) && said.startsWith("YES: ");
  const replies = answer.lines.flatMap(replyIn).map((r, i) => ({ ...r, temperature: own[i]?.temperature }));
  const fits = (r, i) => r.slot === numbers[i] && r.tokens === own[i].reply.length && Number.isSafeInteger(r.bits);
  if (!yes || replies.length !== own.length || !replies.every(fits)) {
    stop(`Anthropic's verifier gave no verdict: ${said.replace(/^NO VERDICT: /, "")}`);
  }
  const digest = (word) => answer.lines.find((line) => line.startsWith(`${word} `))?.slice(word.length + 1);
  const batch = batchHash(result.model, digest("digest"), digest("places"));
  return { ...result, accepted: true, verdict: verdictOf(kind.toy, replies), batch, replies };
}

// ------------------------------------------------------------------------------------------------ seals

const batchLeaf = (salt, model, batch) =>
  sha256("\0HashProve/batch-seal/v1\0", salt, raw(model, "the model"), raw(batch, "the batch"));

/**
 * One seal for batches without bundles.
 *
 * @param batches each with its plan, weights, safeguard and batch, as verifyBatch gives them
 * @returns the root to publish, and a receipt for each batch, for all of its customers. Receipts still lack the seal's place
 */
export function sealBatches(batches) {
  const salts = batches.map(() => randomBytes(32));
  const { root, paths } = grow(batches.map((b, i) => batchLeaf(salts[i], modelOf(b), b.batch)));
  const receipts = batches.map(({ plan, weights, safeguard, batch }, index) => ({
    hashprove: "batch-receipt-v1",
    salt: salts[index].toString("hex"),
    plan,
    weights,
    safeguard,
    batch,
    index,
    path: paths[index],
  }));
  return { root, receipts };
}

/** Works out which root a batch's receipt leads to. `sequence` is missing until its seal is known to be on the ledger. */
export function parseBatchReceipt(bytes) {
  const r = parsePlace(bytes, "batch-receipt-v1", "a HashProve receipt for a batch");
  if (!isEntityId(r.topic)) reject("this receipt names no topic");
  if (!isNetwork(r.network)) reject("this receipt names no network that this package knows");
  const pins = {
    plan: hash32(r.plan, "the receipt's plan"),
    weights: hash32(r.weights, "the receipt's commitment to the weights"),
    safeguard: hash32(r.safeguard, "the receipt's commitment to the safeguard"),
  };
  const model = modelOf(pins);
  const batch = hash32(r.batch, "the receipt's batch");
  const root = climb(batchLeaf(raw(r.salt, "the receipt's salt"), model, batch), r);
  return { ...pins, model, batch, root, network: r.network, topic: r.topic, sequence: r.sequence, hashscan: r.hashscan };
}
