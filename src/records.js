// What HashProve writes to a Consensus Service topic: one small JSON record a message, in one exact spelling.
import { COMPACT } from "./bundle.js";
import { base64, stop } from "./util.js";

const LIMIT = 1024; // what fits into one message
// People read these texts. So there is nothing in them that does not show, no blank but the plain one, and no pile of
// accents. Their length counts in bytes, because no character is wider on a screen than it has bytes.
const HIDES = /[^\p{L}\p{M}\p{N}\p{P}\p{S} ]|[\p{DI}\u2800]|\p{M}{4}/u;
const text = (most) => (v) => typeof v === "string" && v !== "" && Buffer.byteLength(v) <= most && !HIDES.test(v);
const hash = (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const optional = (test) => (v) => v === undefined || test(v);

const SHAPES = {
  /** A commitment and the SP1 program that checks proofs against it. Its sequence number is the model's name. */
  model: { name: text(60), commitment: hash, program: hash, uri: optional(text(200)) },
  /** The root of a batch of proofs. It says nothing about them, not even how many there are. */
  seal: { root: hash },
  /** The root of a batch of texts. It shows when they existed, and not who wrote them. */
  texts: { root: hash },
  /** A whole proof, for everybody to see. */
  proof: {
    program: hash,
    proof: (v) => base64(v)?.length === COMPACT,
  },
  /** Withdraws the model record with this number. Counts only from the account that wrote that record. */
  revoke: { model: (v) => Number.isSafeInteger(v) && v > 0, reason: text(200) },
};

function spell(op, fields) {
  const shape = SHAPES[op];
  const out = { p: "hashprove", v: 1, op };
  for (const [key, test] of Object.entries(shape)) {
    if (!test(fields[key])) return null;
    if (fields[key] !== undefined) out[key] = fields[key];
  }
  const json = JSON.stringify(out);
  return Buffer.byteLength(json) <= LIMIT ? json : null;
}

export const encodeRecord = (op, fields) =>
  spell(op, fields) ?? stop(`a ${op} record cannot hold these values. A name takes up to 60 bytes, a reason or URI up to 200, and all of it must show`);

/** The record in a message, or null. Only the exact bytes that encodeRecord gives count, so no two readers differ. */
export function decodeRecord({ bytes, sequence, timestamp, payer }) {
  let value;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value?.op !== "string" || !Object.hasOwn(SHAPES, value.op)) return null;
  if (!Buffer.from(spell(value.op, value) ?? "").equals(bytes)) return null;
  return { ...value, sequence, timestamp, payer };
}

/** The model that record `number` describes, with the time and reason if its writer has withdrawn it. */
export function modelAt(log, number, records = log.messages.map(decodeRecord)) {
  const model = records[number - 1];
  if (model?.op !== "model") return stop(`record ${number} of ${log.topic} is not a model`);
  const by = records.slice(number).find((r) => r?.op === "revoke" && r.model === number && r.payer === model.payer);
  return { ...model, revoked: by && { timestamp: by.timestamp, reason: by.reason } };
}
