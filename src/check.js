// One check for every form a proof comes in: a file, a private receipt, a public record, a hashinal.
import { statSync } from "node:fs";
import { coverage, inputMatches, parseBundle, tokenFile } from "./bundle.js";
import { parseCertificate } from "./certificate.js";
import { decide, modelIn, modelOf, openReply, parseBatchReceipt, parseReply, parseRequests, verifyBatch } from "./flashprove2.js";
import { checkLink, history, hostOf, network, pageOf, read } from "./hedera.js";
import { decodeFile, topicOf } from "./inscription.js";
import PROGRAMS from "./programs.json" with { type: "json" };
import { decodeRecord, modelAt } from "./records.js";
import { parseReceipt } from "./seal.js";
import { proofHolds } from "./verify.js";
import { Problem, hash32, isEntityId, parseRef, readFile, reject, stop, when } from "./util.js";

export { PROGRAMS };
export const programName = (vkey) => Object.keys(PROGRAMS).find((name) => PROGRAMS[name].vkey === vkey);
export function programKey(text) {
  if (Object.hasOwn(PROGRAMS, text ?? "")) return PROGRAMS[text].vkey;
  if (!text) stop(`say which SP1 program you trust: --program KEY, or one of ${Object.keys(PROGRAMS).join(", ")}`);
  return hash32(text, "the program key");
}

export const isFolder = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

const kindOf = (bytes) => {
  try {
    return JSON.parse(bytes.toString("utf8")).hashprove;
  } catch {}
};
/** A receipt for a bundle, or for a whole batch of FlashProve 2. */
export const readReceipt = (bytes) => (kindOf(bytes) === "batch-receipt-v1" ? parseBatchReceipt(bytes) : parseReceipt(bytes));

/** The proof behind whatever the user named, with what that source says about it, and what it leaves open. */
async function find(what, net, logOf) {
  const open = ["the certificate's name and text are its maker's own words"];
  const nft = /^nft\/(.*)$/.exec(what);
  if (nft) {
    const { id, number } = parseRef(nft[1], "an NFT");
    const path = `/api/v1/tokens/${id}`;
    const found = (await read(net, `${path}/nfts/${number}`, (n) => [n.metadata, n.deleted])) ?? stop(`${net.name} has no NFT ${nft[1]}`);
    if (found.deleted) reject(`the NFT ${nft[1]} was burned`);
    what = Buffer.from(found.metadata ?? "", "base64").toString("utf8");
    if (!topicOf(what)) reject(`the NFT ${nft[1]} does not point at a hashinal`);
    const token = await read(net, path, (t) => [t.metadata_key]);
    if (token?.metadata_key) open.push("its collection has a metadata key, whose holder can make this NFT point elsewhere");
  }
  if (topicOf(what)) {
    const log = await logOf(topicOf(what));
    const { at, ...file } = decodeFile(log);
    const { timestamp, payer } = at;
    return { ...parseCertificate(file), hashinal: { topic: log.topic, timestamp, payer }, open };
  }
  const { id, number } = parseRef(what, "a public proof");
  const log = await logOf(id);
  const record = log.messages[number - 1] && decodeRecord(log.messages[number - 1]);
  if (record?.op !== "proof") stop(`record ${number} of ${id} is not a public proof`);
  return { compact: Buffer.from(record.proof, "base64"), program: record.program, published: place(id, record) };
}
const place = (topic, { sequence, timestamp, payer }) => ({ topic, sequence, timestamp, payer });
const earlier = (a, b) => BigInt(a.replace(".", "")) < BigInt(b.replace(".", ""));

/** The customer's own reply behind a FlashProve 2 bundle. Whether other replies of the bundle pass doesn't matter here. */
function myReply(bundle, o) {
  const file = parseReply(readFile(o.reply, "reply"));
  const requests = parseRequests(readFile(o.request ?? stop("pass --request FILE: your own request with its reply"), "request"));
  const opened = requests.filter((r) => (r.number ?? file.slot) === file.slot).map((r) => openReply(file, r, o));
  const sound = (r) => r.root === bundle.output && r.model === bundle.commitment;
  return opened.find(sound) ?? reject("the proof is about another request or reply than yours");
}

/** Always the first thing that a pass leaves open. */
const SOURCE = "the source of the model is not checked: if it came from whoever sent the proof, this pass shows nothing";

/**
 * Checks a proof against a model that the caller names. Throws a Problem if it does not pass: `rejected` is true
 * when the evidence is bad, and false when nothing could be decided.
 *
 * @param what a bundle or receipt file, or "0.0.T/N" (public proof), "hcs://1/0.0.T" (hashinal), "nft/0.0.T/N"
 * @param o.model "0.0.T/N", a model record; or both `o.commitment` and `o.program`. Never take these from the
 *        party that sent the proof: any program can print "YES".
 * @param o.modelFiles, o.flashproveProof, o.request, o.reply file paths. With them, the proof is tied to this
 *        prompt and this reply.
 * @returns what the proof shows, and in `missing` what it leaves open. If the model was withdrawn after this proof was
 *          recorded, `model.revoked` says when and why. If before, or if nobody knows, the Problem has it as `revoked`.
 */
export async function check(what, o = {}) {
  const folder = isFolder(what);
  const onLedger = !folder && /^(nft\/|hcs:\/\/|0\.0\.\d+\/)/.test(what);
  const bytes = onLedger || folder ? null : readFile(what, "proof");
  const receipt = bytes?.[0] === 0x7b && readReceipt(bytes);
  const batch = folder || Boolean(receipt?.batch);
  if (o.batch && !receipt?.batch) stop("--batch goes with a receipt for a whole batch, and this is none");
  if (batch && (o.reply || o.flashproveProof || o.modelFiles)) stop("for a whole batch, pass --request alone: your requests with their replies");
  // Whoever sent the receipt must not decide on which network the model is looked up.
  if (receipt && o.model && !o.network && receipt.network !== "mainnet") {
    stop(`this receipt is for ${receipt.network}: add --network ${receipt.network} if the model ${o.model} is there too`);
  }
  const name = o.network ?? (receipt ? receipt.network : "mainnet");
  const net = network(name, o.mirror);
  if (receipt && !Number.isSafeInteger(receipt.sequence)) stop("this receipt is not finished: run hashprove recover on it");
  if (receipt && receipt.network !== name) reject(`this receipt is for ${receipt.network}, not for ${name}`);

  const logs = new Map();
  const logOf = async (topic) => {
    if (!logs.has(topic)) logs.set(topic, await history(net, topic));
    return logs.get(topic);
  };

  /** What the ledger says about a proof that holds, and what stays open. The same for bundles and batches. */
  const finish = async (pin, found, result, missing) => {
    let sealed;
    if (receipt) {
      const log = await logOf(receipt.topic);
      const record = log.messages[receipt.sequence - 1] && decodeRecord(log.messages[receipt.sequence - 1]);
      if (record?.op !== "seal" || record.root !== receipt.root) reject("no such seal on the ledger for this receipt");
      checkLink(receipt, record.timestamp);
      sealed = { ...place(receipt.topic, record), hashscan: pageOf(name, record.timestamp) };
    }

    // A proof that was on record before its model was withdrawn still shows what it showed then.
    const { hashinal, published } = found;
    const since = (sealed ?? published ?? hashinal)?.timestamp;
    const { revoked } = pin;
    if (revoked) {
      const withdrawal = `its provider withdrew the model ${o.model} on ${when(revoked.timestamp)}`;
      if (!since || !earlier(since, revoked.timestamp)) throw Object.assign(new Problem(withdrawal, true), { revoked });
      missing.splice(1, 0, `${withdrawal}, after this proof was recorded`);
    }
    if (!o.model) missing.push("withdrawal not looked up");
    if (pin.program && !programName(pin.program)) missing.push("its program is unknown to this package");
    missing.push(...(found.open ?? []));
    for (const log of logs.values()) {
      if (!log.permanent || !log.guarded) missing.push(`others can write to or delete the log ${log.topic}`);
    }
    if (logs.size && net.mirrors.length === 1) missing.push("only one mirror node asked");
    if (logs.size && name !== "mainnet") missing.push(`${name} only`);

    const model = pin.name && { ref: o.model, name: pin.name, revoked };
    return { commitment: pin.commitment, ...result, model, sealed, published, hashinal, missing };
  };

  let pin;
  if (o.model) {
    if (o.commitment || o.program) stop("pass --model, or --commitment and --program, not both");
    const { id, number } = parseRef(o.model, "--model");
    pin = modelAt(await logOf(id), number);
  } else {
    pin = { commitment: hash32(o.commitment, "the model's commitment"), program: batch ? null : programKey(o.program) };
  }
  if (batch) {
    const at = folder ? what : (o.batch ?? stop("this is a receipt for a whole batch: pass --batch FOLDER too, the batch that its provider gave you"));
    const requests = parseRequests(readFile(o.request ?? stop("pass --request FILE: your own requests with their replies"), "requests"));
    const ids = receipt || modelIn(at);
    if (modelOf(ids) !== pin.commitment) reject(`the batch is about another model: ${modelOf(ids)}`);
    const r = await verifyBatch({ folder: at, requests, ...ids, toys: o.toys });
    const { covers, missing } = decide(r, o);
    if (receipt && r.batch !== receipt.batch) reject("the receipt is for another batch");
    return finish({ ...pin, program: null }, {}, { verdict: r.verdict, batch: r.batch, replies: r.replies, covers }, [SOURCE, ...missing]);
  }

  const found = onLedger ? await find(what, net, logOf) : receipt || { compact: bytes };
  const bundle = parseBundle(found.compact);
  if (bundle.commitment !== pin.commitment) reject(`the proof is about another model: ${bundle.commitment}`);
  if (found.program && found.program !== pin.program) reject(`the proof comes from another program: ${found.program}`);
  const mine = o.reply && kindOf(readFile(o.reply, "reply")) === "flashprove2-reply-v1" && myReply(bundle, o);
  const accepted = mine || bundle.verdict === "YES" || (o.allowWithinLimits && bundle.verdict === "WITHIN LIMITS");
  if (!accepted) reject(`the verdict is ${bundle.verdict}`);
  if (bundle.callStatus || bundle.resultStatus) reject("the FlashProve check inside the proof did not end cleanly");
  if (!(await proofHolds(pin.program, bundle))) reject("the zero-knowledge proof is not valid");

  if (mine) {
    const { covers, missing } = decide(mine, o);
    const { input, output } = bundle;
    const result = { verdict: mine.verdict, program: pin.program, input, output, replies: mine.replies, covers };
    return finish(pin, found, result, [SOURCE, ...missing]);
  }

  // A hashinal can carry the prompt and reply. The caller's own come first.
  const own = {
    request: o.request ? tokenFile(o.request, "request") : found.request,
    reply: o.reply ? tokenFile(o.reply, "reply") : found.reply,
  };
  const missing = [SOURCE];
  let covers;
  if (o.flashproveProof && o.modelFiles && own.request && own.reply) {
    const flashproveProof = readFile(o.flashproveProof, "FlashProve proof");
    const files = { modelFiles: o.modelFiles, flashproveProof, ...own, commitment: bundle.commitment };
    if (!inputMatches(bundle.input, files)) reject("the proof is about another prompt, reply or proof file");
    const part = coverage(own.request);
    covers = part.covers;
    if (!part.all) missing.push("only some tokens covered");
  } else if (o.flashproveProof || o.modelFiles || o.request || o.reply) {
    stop("to tie the proof to a prompt, pass --request, --reply, --flashprove-proof and --model-files together");
  } else {
    missing.push(found.request ? "the prompt and reply it shows are not checked" : "not tied to a prompt and reply");
  }

  const { verdict, input, output } = bundle;
  return finish(pin, found, { verdict, program: pin.program, input, output, covers }, missing);
}

/** Reads a provider's log: what it registered, withdrew, sealed and published. Public proofs are listed, not checked. */
export async function audit(topic, o = {}) {
  const net = network(o.network ?? "mainnet", o.mirror);
  if (!isEntityId(topic)) stop("audit takes a topic ID, such as 0.0.12345");
  const log = await history(net, topic);
  const records = log.messages.map(decodeRecord);
  const of = (op) => records.filter((r) => r?.op === op);
  return {
    topic,
    network: net.name,
    mirrors: net.mirrors.map(hostOf),
    permanent: log.permanent,
    guarded: log.guarded,
    models: of("model").map((m) => modelAt(log, m.sequence, records)),
    seals: of("seal"),
    texts: of("texts"),
    proofs: of("proof"),
    ignored: records.filter((r) => r === null).length,
    messages: log.messages.length,
    runningHash: log.messages.at(-1)?.runningHash ?? null,
  };
}
