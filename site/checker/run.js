// Answers the page with the project's own code. Everything that decides is in ../../src, and none of it is here.
import { parseBundle } from "../../src/bundle.js";
import { check } from "../../src/check.js";
import { parseReceipt } from "../../src/seal.js";
import { checkText, parseTextReceipt } from "../../src/text.js";
import { Problem } from "../../src/util.js";
import { clear, mount } from "./node/fs.js";
import { brotli, unpackBrotli } from "./node/zlib.js";

/** A Problem as `hashprove --json` prints it. Anything else is a mistake in the code, and goes on. */
function refusal(e) {
  if (!(e instanceof Problem)) throw e;
  return { result: e.rejected ? "failed" : "no-verdict", reason: e.message, revoked: e.revoked };
}

async function attempt(work) {
  try {
    return { result: "passed", ...(await work()) };
  } catch (e) {
    return refusal(e);
  }
}

/**
 * The object that `hashprove check --json` prints for the same proof and the same options.
 *
 * @param proof a reference, such as "0.0.12345/1", or the bytes of a file
 * @param options as src/check.js takes them: model, or commitment and program; and network
 * @param tie what ties the proof to a text: { request, reply, flashproveProof: bytes, modelFiles: { path: bytes } }
 */
export async function run({ proof, options = {}, tie = {} }) {
  clear();
  brotli.asked = brotli.unpacked = null;
  const what = typeof proof === "string" ? proof : "proof";
  if (what !== proof) mount(what, proof);
  const o = { ...options };
  for (const name of ["request", "reply", "flashproveProof"]) {
    if (tie[name]) mount((o[name] = name), tie[name]);
  }
  if (tie.modelFiles) o.modelFiles = "model-files";
  for (const [path, bytes] of Object.entries(tie.modelFiles ?? {})) mount(`model-files/${path}`, bytes);

  const answer = await attempt(() => check(what, o));
  if (!brotli.asked) return answer;
  const supported = await unpackBrotli();
  if (supported) return attempt(() => check(what, o));
  return { result: "no-verdict", reason: "this hashinal is packed with brotli, which this browser cannot unpack" };
}

/** The object that `hashprove text check --json` prints for the same receipt. */
export const runText = (bytes) => attempt(() => checkText(bytes));

/** Files of HashProve that are no proof by themselves. */
const ELSEWHERE = {
  "batch-receipt-v1":
    "this receipt is for a whole batch of FlashProve 2, which is too large for this page. The command line checks it: " +
    "hashprove check receipt.json --batch FOLDER --request FILE --model 0.0.TOPIC/N",
  "flashprove2-reply-v1": "this file is not a proof. It ties one to your reply, so choose the proof here, and this file further down",
};

/** What a file says about itself. None of it is checked: anybody can write it. */
export function inspect(bytes) {
  try {
    if (bytes[0] !== 0x7b) return { ...about(bytes), bytes };
    const kind = kindOf(bytes);
    if (kind === "text-receipt-v1") return { text: parseTextReceipt(bytes) };
    if (Object.hasOwn(ELSEWHERE, kind)) return { result: "no-verdict", reason: ELSEWHERE[kind] };
    const receipt = parseReceipt(bytes);
    return { ...about(receipt.compact), bytes: receipt.compact, receipt };
  } catch (e) {
    return refusal(e);
  }
}
const about = (bundle) => (({ verdict, commitment }) => ({ verdict, commitment }))(parseBundle(bundle));
function kindOf(json) {
  try {
    return String(JSON.parse(Buffer.from(json).toString("utf8"))?.hashprove);
  } catch {
    return "";
  }
}
