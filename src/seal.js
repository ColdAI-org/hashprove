// Seals: one hash on the Consensus Service for a batch of proofs, and a private receipt for each proof.
import { randomBytes } from "node:crypto";
import { COMPACT } from "./bundle.js";
import { isNetwork } from "./hedera.js";
import { climb, grow, parsePlace } from "./tree.js";
import { base64, hash32, isEntityId, reject, sha256 } from "./util.js";

const LEAF = Buffer.from("\0HashProve/seal-v1\0", "latin1");

/** The salt is what hides the proof: without it, anybody could test guesses against the public root. */
export const leafOf = (salt, program, compact) => sha256(LEAF, salt, Buffer.from(program, "hex"), compact);

/**
 * @returns the root to publish, and a receipt to keep for each bundle. Receipts still lack the seal's place.
 * A receipt gives away how large its batch was, within a range: with a path of d hashes, more than 2^(d-1) proofs and at
 * most 2^d, and at least one more than its index.
 */
export function sealBatch(program, bundles) {
  const salts = bundles.map(() => randomBytes(32));
  const { root, paths } = grow(bundles.map(({ compact }, i) => leafOf(salts[i], program, compact)));
  const receipts = bundles.map(({ compact }, index) => ({
    hashprove: "receipt-v1",
    salt: salts[index].toString("hex"),
    program,
    proof: compact.toString("base64"),
    index,
    path: paths[index],
  }));
  return { root, receipts };
}

/** Works out which root a receipt leads to. `sequence` is missing until its seal is known to be on the ledger. */
export function parseReceipt(bytes) {
  const what = "a HashProve receipt";
  const r = parsePlace(bytes, "receipt-v1", what);
  const compact = base64(r.proof);
  if (compact?.length !== COMPACT) reject(`this is not ${what}`);
  if (!isEntityId(r.topic)) reject("this receipt names no topic");
  if (!isNetwork(r.network)) reject("this receipt names no network that this package knows");
  const program = hash32(r.program, "the receipt's program");
  const root = climb(leafOf(Buffer.from(hash32(r.salt, "the receipt's salt"), "hex"), program, compact), r);
  return { compact, program, root, network: r.network, topic: r.topic, sequence: r.sequence, hashscan: r.hashscan };
}
