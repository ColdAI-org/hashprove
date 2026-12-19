// The proof bundle: 128 bytes of public values ("FPV1") and a 356-byte SP1 Groth16 proof.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFile, reject, stop } from "./util.js";

const PV = 128;
const PROOF = 356;
export const COMPACT = PV + PROOF; // as it goes into receipts and records
const ABI = 640; // abi.encode(bytes publicValues, bytes proof), as contracts take it

export const VERDICTS = [, "YES", "WITHIN LIMITS", "NO", "NOT A VERIFICATION", "NOT CHECKED"];

function word(n) {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(n, 28);
  return b;
}
const abiEncode = (pv, proof) =>
  Buffer.concat([word(0x40), word(0xe0), word(PV), pv, word(PROOF), proof, Buffer.alloc(28)]);

/** Takes either form and refuses anything that is not exactly one of them. */
export function parseBundle(bytes) {
  const b = Buffer.from(bytes);
  let pv, proof;
  if (b.length === COMPACT) {
    pv = b.subarray(0, PV);
    proof = b.subarray(PV);
  } else if (b.length === ABI) {
    pv = b.subarray(0x60, 0x60 + PV);
    proof = b.subarray(0x100, 0x100 + PROOF);
    if (!abiEncode(pv, proof).equals(b)) reject("the proof bundle is not in its standard form");
  } else reject(`a proof bundle has ${ABI} or ${COMPACT} bytes, and this has ${b.length}`);

  const sound =
    pv.toString("latin1", 0, 4) === "FPV1" &&
    pv.readUInt16BE(4) === 1 &&
    pv.readUInt16BE(6) === 0 &&
    pv[9] === 0 &&
    pv.subarray(112).every((x) => x === 0) &&
    VERDICTS[pv[8]];
  if (!sound) reject("the proof's public values are not FPV1 version 1");
  return {
    publicValues: pv,
    proof,
    compact: Buffer.concat([pv, proof]),
    abi: abiEncode(pv, proof),
    verdict: VERDICTS[pv[8]],
    callStatus: pv.readUInt16BE(10),
    resultStatus: pv.readUInt32BE(12),
    commitment: pv.toString("hex", 16, 48),
    input: pv.toString("hex", 48, 80),
    output: pv.toString("hex", 80, 112),
  };
}

/**
 * Whether a proof's input digest is that of these files. This ties a proof to a prompt and a reply: the digest
 * covers the model's public files, the request, the next token and the whole FlashProve proof file.
 */
export function inputMatches(input, { modelFiles, request, reply, flashproveProof, commitment }) {
  const file = (...path) => readFile(join(modelFiles, ...path), "model file");
  let leaves;
  try {
    leaves = readdirSync(join(modelFiles, "ivk", "leaf")).filter((f) => /^(0|[1-9]\d{0,8})\.bin$/.test(f));
  } catch {
    stop(`${modelFiles} has no folder ivk/leaf: pass the folder that holds config/ and ivk/`);
  }
  const part = (h, b) => {
    const length = Buffer.alloc(8);
    length.writeBigUInt64LE(BigInt(b.length));
    return h.update(length).update(b);
  };
  const start = createHash("sha256").update("FlashProve/input-v1\0");
  for (const f of ["policy.txt", "layout.txt", "KL.bin"]) part(start, file("config", f));
  part(start, file("ivk", "key.bin"));
  // A key can have several leaf tables, and the proof names one. Only its own gives the right digest.
  return leaves.some((name) => {
    const h = start.copy();
    const number = Buffer.alloc(4);
    number.writeUInt32LE(parseInt(name, 10));
    part(h, file("ivk", "leaf", name)).update(number);
    for (const b of [request, reply, flashproveProof, Buffer.from(commitment, "latin1")]) part(h, b);
    return h.digest("hex") === input;
  });
}

/** A request or reply as FlashProve takes it: token numbers of 32 bits. One of their bytes is always zero, and text has none. */
export function tokenFile(path, what) {
  const file = readFile(path, `${what} file`);
  if (file.includes(0)) return file;
  return stop(`the ${what} file is not one of FlashProve's, which hold token numbers: it looks like plain text. Pass the file that the proof was made with`);
}

/**
 * What a request file asks to have checked: T tokens, then the first and the end position, all 32-bit. `all` is true if
 * that is everything.
 */
export function coverage(request) {
  if (request.length < 12 || request.length % 4) stop("the request file is not a FlashProve request");
  const T = request.length / 4 - 2;
  const r = request.readUInt32LE(4 * T);
  const e = request.readUInt32LE(4 * T + 4);
  if (r >= e || e > T) stop("the request file is not a FlashProve request");
  const last = Math.min(e, T - 1);
  const own = last > r ? `tokens ${r + 1} to ${last} of the request's ${T} (counted from 0)` : "";
  return { covers: [own, e === T ? "the next token" : ""].filter(Boolean).join(" and "), all: r === 0 && e === T };
}
