// The check on the page has to answer exactly as the command line does. So every case here goes to both: to src/check.js, and
// to the same file as esbuild bundles it for browsers.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync } from "node:zlib";
import { build } from "esbuild";
import { parseBundle } from "../../src/bundle.js";
import { certificate } from "../../src/certificate.js";
import { check } from "../../src/check.js";
import { encodeFile } from "../../src/inscription.js";
import { encodeRecord } from "../../src/records.js";
import { sealBatch } from "../../src/seal.js";
import { checkText, prepareText, textReceipt } from "../../src/text.js";
import { grow } from "../../src/tree.js";
import { Problem } from "../../src/util.js";
import { CHECKER } from "../build.mjs";
import { Mirror } from "./mirror.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const work = mkdtempSync(join(tmpdir(), "hashprove-site-"));
after(() => rmSync(work, { recursive: true, force: true }));

await build({ ...CHECKER, entryPoints: [here("../checker/run.js")], bundle: true, format: "esm", outfile: join(work, "checker.mjs"), logLevel: "silent" });
const { run, runText, inspect } = await import(pathToFileURL(join(work, "checker.mjs")));

const programs = JSON.parse(readFileSync(here("../../src/programs.json"), "utf8"));
const example = (name, program) => {
  const file = readFileSync(here(`../../fixtures/${name}/bundle.bin`));
  const { commitment } = parseBundle(file);
  return { file, program, commitment, pins: { commitment, program } };
};
const FULL = example("full-size", "trustless-ai-1.1.2");
const SMALL = example("small", "trustless-ai-1.1.0");
const SMALL_111 = example("small-1.1.1", "trustless-ai-1.1.1");

/** An answer of src, as the command line prints it with --json. */
async function printed(work) {
  try {
    return { result: "passed", ...(await work()) };
  } catch (e) {
    if (!(e instanceof Problem)) throw e;
    return { result: e.rejected ? "failed" : "no-verdict", reason: e.message, revoked: e.revoked };
  }
}
/** What src/check.js says. It wants files, so the bytes go to disk first. */
async function commandLine({ proof, options = {}, tie = {} }) {
  const put = (name, bytes) => {
    mkdirSync(dirname(join(work, name)), { recursive: true });
    writeFileSync(join(work, name), bytes);
    return join(work, name);
  };
  const o = { ...options };
  for (const name of ["request", "reply", "flashproveProof"]) if (tie[name]) o[name] = put(name, tie[name]);
  for (const [path, bytes] of Object.entries(tie.modelFiles ?? {})) put(`model-files/${path}`, bytes);
  if (tie.modelFiles) o.modelFiles = join(work, "model-files");
  return printed(() => check(typeof proof === "string" ? proof : put("proof", proof), o));
}

/** Compares the two answers, and gives back the one that they agree on. */
function same(...answers) {
  const [theirs, ours] = answers.map((a) => JSON.parse(JSON.stringify(a)));
  assert.deepEqual(ours, theirs);
  return ours;
}
/** Asks both about a proof. */
const ask = async (proof, options, tie) => same(await commandLine({ proof, options, tie }), await run({ proof, options, tie }));
/** Asks both about the receipt of a text. */
const askText = async (bytes) => same(await printed(() => checkText(bytes)), await runText(bytes));
const passes = async (...args) => {
  const answer = await ask(...args);
  assert.equal(answer.result, "passed", answer.reason);
  return answer;
};
const refuses = (result) => async (why, ...args) => {
  const answer = await ask(...args);
  assert.equal(answer.result, result);
  assert.match(answer.reason, why);
  return answer;
};
const fails = refuses("failed");
const undecided = refuses("no-verdict");

const flip = (file, at, bit = 0) => {
  const out = Buffer.from(file);
  out[at] ^= 1 << bit;
  return out;
};
/** Not every browser unpacks brotli, and not every Node does it as browsers do. */
const brotliHere = (() => {
  try {
    return !!new DecompressionStream("brotli");
  } catch {
    return false;
  }
})();
/** Replaces the network for one test. */
const online = (t) => {
  const mirror = new Mirror();
  t.mock.method(globalThis, "fetch", mirror.fetch);
  return mirror;
};

// ------------------------------------------------------------------------------------------------ files

test("real proofs pass, in both forms, with the program by name or by key", async () => {
  for (const { file, pins, program, commitment } of [FULL, SMALL, SMALL_111]) {
    const { input, output, verdict } = await passes(file, pins);
    assert.equal(verdict, "YES");
    assert.deepEqual([input, output].map((h) => h.length), [64, 64]);
    const { compact } = parseBundle(file);
    assert.equal(compact.length, 484);
    await passes(compact, pins);
    await passes(file, { commitment: `0x${commitment.toUpperCase()}`, program: programs[program].vkey });
  }
});

test("another model and another program are refused", async () => {
  await fails(/about another model/, FULL.file, { ...FULL.pins, commitment: SMALL.commitment });
  await fails(/about another model/, SMALL.file, { ...SMALL.pins, commitment: "00".repeat(32) });
  for (const program of [SMALL.program, SMALL_111.program, "00".repeat(32), randomBytes(32).toString("hex")]) {
    await fails(/proof is not valid/, FULL.file, { ...FULL.pins, program });
  }
});

test("without a model or a program, nothing is decided", async () => {
  await undecided(/commitment must be 64 hex digits/, FULL.file, {});
  await undecided(/commitment must be 64 hex digits/, FULL.file, { program: FULL.program });
  await undecided(/which SP1 program you trust/, FULL.file, { commitment: FULL.commitment });
  await undecided(/program key must be 64 hex digits/, FULL.file, { commitment: FULL.commitment, program: "trustless-ai-9" });
});

test("one changed bit anywhere is refused", async () => {
  for (const { file, pins } of [FULL, { ...SMALL, file: parseBundle(SMALL.file).compact }]) {
    const places = new Set([0, 31, 63, 64, 72, 80, 111, 112, 143, 208, 255, file.length - 1]);
    while (places.size < 40) places.add(randomInt(file.length));
    for (const at of places) {
      const { result, reason } = await ask(flip(file, at, randomInt(8)), pins);
      assert.equal(result, "failed", `byte ${at}: ${reason}`);
    }
  }
});

test("files of another size or kind are refused", async () => {
  for (const size of [0, 1, 127, 483, 485, 639, 641, 1280]) await fails(/./, Buffer.concat([FULL.file, FULL.file]).subarray(0, size), FULL.pins);
  await fails(/./, randomBytes(640), FULL.pins);
  await fails(/./, Buffer.alloc(484), FULL.pins);
  for (const text of ["{}", "{", "[]", '{"hashprove":"receipt-v1"}', "null"]) await fails(/./, Buffer.from(text), FULL.pins);
});

test("a verdict that is not YES never passes, whatever else the caller takes", async () => {
  for (const verdict of [0, 2, 3, 4, 5]) {
    const file = Buffer.from(parseBundle(FULL.file).compact);
    file[8] = verdict;
    for (const allowWithinLimits of [undefined, true]) {
      const { result, reason } = await ask(file, { ...FULL.pins, allowWithinLimits });
      assert.equal(result, "failed", reason);
    }
  }
  const file = Buffer.from(parseBundle(FULL.file).compact);
  file[8] = 2;
  await fails(/^the verdict is WITHIN LIMITS/, file, FULL.pins); // client/checker.js looks for these words
  await fails(/proof is not valid/, file, { ...FULL.pins, allowWithinLimits: true });
});

/** FlashProve 0.16 keeps tokens as numbers of 32 bits. */
const tokens = (...numbers) => Buffer.from(new Uint32Array(numbers).buffer);

test("tying a proof to a text needs all four files, and the right ones", async () => {
  const tie = {
    request: tokens(5, 70_000, 9, 1, 2),
    reply: tokens(70_001),
    flashproveProof: randomBytes(5_000),
    modelFiles: { "config/policy.txt": Buffer.from("x"), "config/layout.txt": Buffer.from("y"), "config/KL.bin": randomBytes(9), "ivk/key.bin": randomBytes(9), "ivk/leaf/0.bin": randomBytes(9), "ivk/leaf/1.bin": randomBytes(9) },
  };
  await fails(/another prompt, reply or proof file/, FULL.file, FULL.pins, tie);
  for (const left of Object.keys(tie)) await undecided(/together/, FULL.file, FULL.pins, { ...tie, [left]: undefined });
  for (const text of ["request", "reply"]) {
    await undecided(/it looks like plain text/, FULL.file, FULL.pins, { ...tie, [text]: Buffer.from("How many ants?") });
  }
});

test("the small file of FlashProve 2 ties a proof with the customer's own request alone", async () => {
  const from = (name) => here(`../../fixtures/flashprove2-program/${name}`);
  const [request, reply] = ["request.json", "reply.json"].map((name) => readFileSync(from(name)));
  const said = Buffer.from(readFileSync(from("public-values.hex"), "utf8").trim(), "hex");
  const file = Buffer.concat([said, parseBundle(FULL.file).compact.subarray(128)]); // its values, with another proof
  const pins = { commitment: said.subarray(16, 48).toString("hex"), program: FULL.program };
  const refused = async (...args) => {
    const { result, reason } = await ask(...args);
    assert.notEqual(result, "passed");
    return reason;
  };
  assert.match(await refused(file, pins, { request, reply }), /toy/i); // this one is Anthropic's toy, which proves nothing
  assert.match(await refused(file, pins, { reply }), /--request/);
  await refused(file, pins, { request: Buffer.from("What is 2 + 2?"), reply });
  await refused(FULL.file, FULL.pins, { request, reply });
  await refused(file, pins, { request, reply: Buffer.from(String(reply).replace('"slot"', '"other"').replace('"index":0', '"index":1')) });
  assert.match(inspect(reply).reason, /not a proof/);
});

// ------------------------------------------------------------------------------------------------ on Hedera

const T = { log: "0.0.5001", file: "0.0.5002", other: "0.0.5003", token: "0.0.7001" };
const key = (program) => programs[program].vkey;
const modelRecord = ({ commitment, program }, name = "Test model") => encodeRecord("model", { name, commitment, program: key(program) });
const proofRecord = ({ file, program }) => encodeRecord("proof", { program: key(program), proof: parseBundle(file).compact.toString("base64") });

test("a public proof passes against the model's record, and shows its place and time", async (t) => {
  const mirror = online(t);
  mirror.topic(T.log, [modelRecord(FULL), "not a record", modelRecord(SMALL, "The small one"), proofRecord(FULL), proofRecord(SMALL)]);
  const { model, published, program } = await passes(`${T.log}/4`, { model: `${T.log}/1` });
  assert.deepEqual([model.name, published.sequence, published.topic, program], ["Test model", 4, T.log, key(FULL.program)]);
  await passes(`${T.log}/5`, { model: `${T.log}/3`, network: "testnet" });
  await passes(`${T.log}/5`, SMALL.pins);
  await passes(FULL.file, { model: `${T.log}/1` }); // a file, checked against a record
  await fails(/about another model/, `${T.log}/4`, { model: `${T.log}/3` });
  await fails(/./, `${T.log}/4`, { ...FULL.pins, program: SMALL.program });
  await undecided(/./, `${T.log}/1`, FULL.pins);
  await undecided(/./, `${T.log}/99`, FULL.pins);
  await undecided(/./, `${T.log}/4`, { model: `${T.log}/2` });
  await undecided(/./, "0.0.999/1", FULL.pins);
});

test("a model that its provider withdrew, and one that somebody else tried to withdraw", async (t) => {
  const mirror = online(t);
  const revoke = (payer) => ({ payer, text: encodeRecord("revoke", { model: 1, reason: "wrong weights" }) });
  const asked = { model: `${T.log}/1` };
  mirror.topic(T.log, [modelRecord(FULL), revoke("0.0.6666")]);
  assert.equal((await passes(FULL.file, asked)).model.revoked, undefined);
  // Only a proof that was on record before the withdrawal still shows what it showed then.
  mirror.topic(T.log, [modelRecord(FULL), proofRecord(FULL), revoke("0.0.6666"), revoke("0.0.1001"), proofRecord(FULL)]);
  const { revoked } = await fails(/withdrew the model/, FULL.file, asked);
  assert.equal(revoked.reason, "wrong weights");
  await fails(/withdrew the model/, `${T.log}/5`, asked);
  const { model, missing } = await passes(`${T.log}/2`, asked);
  assert.equal(model.revoked.reason, "wrong weights");
  assert.ok(missing.some((m) => m.startsWith("its provider withdrew the model")));
});

test("receipts pass with their seal, and only with it", async (t) => {
  const mirror = online(t);
  const { root, receipts } = sealBatch(key(FULL.program), [1, 2, 3].map(() => parseBundle(FULL.file)));
  mirror.topic(T.log, [modelRecord(FULL), encodeRecord("seal", { root }), encodeRecord("seal", { root: "11".repeat(32) })]);
  const place = { network: "mainnet", topic: T.log, sequence: 2 };
  const receipt = (changes = {}, of = receipts[1]) => Buffer.from(JSON.stringify({ ...of, ...place, ...changes }));
  for (const of of receipts) {
    const { sealed } = await passes(receipt({}, of), FULL.pins);
    assert.deepEqual([sealed.topic, sealed.sequence], [T.log, 2]);
  }
  await passes(receipt(), { model: `${T.log}/1` });
  assert.equal(inspect(receipt()).receipt.topic, T.log);

  await fails(/no such seal/, receipt({ sequence: 3 }), FULL.pins);
  await fails(/no such seal/, receipt({ sequence: 1 }), FULL.pins);
  await fails(/no such seal/, receipt({ salt: "22".repeat(32) }), FULL.pins);
  await fails(/no such seal/, receipt({ index: 2 }), FULL.pins);
  await fails(/./, receipt({ proof: flip(parseBundle(FULL.file).compact, 200).toString("base64") }), FULL.pins);
  await fails(/./, receipt({ path: [] }), FULL.pins);
  await fails(/./, receipt(), { ...FULL.pins, network: "testnet" });
  await undecided(/recover/, receipt({ sequence: undefined }), FULL.pins);
});

test("hashinals pass, packed with zstd or brotli, and through an NFT", async (t) => {
  const mirror = online(t);
  const bundle = parseBundle(FULL.file);
  const file = Buffer.from(certificate({ bundle, program: key(FULL.program), name: "One reply", image: "hcs://1/0.0.1", mime: "image/svg+xml" }));
  const { memo, messages } = encodeFile(file, "application/json");
  mirror.topic(T.file, messages, { memo });
  const { hashinal } = await passes(`hcs://1/${T.file}`, FULL.pins);
  assert.equal(hashinal.topic, T.file);
  mirror.nfts.set(`${T.token}/nfts/1`, { deleted: false, metadata: Buffer.from(`hcs://1/${T.file}`).toString("base64") });
  mirror.nfts.set(`${T.token}/nfts/2`, { deleted: true, metadata: Buffer.from(`hcs://1/${T.file}`).toString("base64") });
  mirror.nfts.set(`${T.token}/nfts/3`, { deleted: false, metadata: Buffer.from("ipfs://somewhere").toString("base64") });
  assert.ok(!(await passes(`nft/${T.token}/1`, FULL.pins)).missing.some((m) => m.includes("metadata key")));
  mirror.tokens.set(T.token, { metadata_key: { key: "ab" } });
  assert.ok((await passes(`nft/${T.token}/1`, FULL.pins)).missing.some((m) => m.includes("metadata key")));
  await fails(/burned/, `nft/${T.token}/2`, FULL.pins);
  await fails(/./, `nft/${T.token}/3`, FULL.pins);
  await undecided(/./, `nft/${T.token}/4`, FULL.pins);

  const packed = (body, digest = createHash("sha256").update(file).digest("hex")) => {
    const text = `data:application/json;base64,${body.toString("base64")}`;
    const parts = text.match(/.{1,900}/g).map((c, o) => JSON.stringify({ o, c }));
    mirror.topic(T.other, parts, { memo: `${digest}:brotli:base64` });
  };
  const brotli = brotliCompressSync(file);
  packed(brotli);
  if (brotliHere) {
    await passes(`hcs://1/${T.other}`, FULL.pins);
    packed(brotli, "00".repeat(32));
    await fails(/not the one its memo names/, `hcs://1/${T.other}`, FULL.pins);
    packed(brotli.subarray(0, 300));
    await fails(/does not unpack/, `hcs://1/${T.other}`, FULL.pins);
  } else {
    const { result, reason } = await run({ proof: `hcs://1/${T.other}`, options: FULL.pins });
    assert.equal(result, "no-verdict");
    assert.match(reason, /brotli/);
  }

  mirror.topic(T.file, messages, { memo, admin_key: { key: "ab" } });
  await fails(/./, `hcs://1/${T.file}`, FULL.pins);
  mirror.topic(T.file, messages, { memo: memo.replace(/^../, "00") });
  await fails(/./, `hcs://1/${T.file}`, FULL.pins);
  mirror.topic(T.file, messages.slice(1), { memo });
  await fails(/./, `hcs://1/${T.file}`, FULL.pins);
});

test("a mirror node that lies is caught", async (t) => {
  const mirror = online(t);
  mirror.topic(T.log, [modelRecord(FULL), "one", "two", proofRecord(FULL), "three", "four", "five"]);
  const asked = [`${T.log}/4`, { model: `${T.log}/1` }];
  const lies = {
    "a changed message": [fails, (m) => (m[1].message = Buffer.from("ONE").toString("base64"))],
    "a changed time": [fails, (m) => (m[1].consensus_timestamp = "1700000000.000000007")],
    "a changed payer": [fails, (m) => (m[0].payer_account_id = "0.0.6666")],
    "a dropped message": [fails, (m) => m.splice(1, 1)],
    "another order": [fails, (m) => m.reverse()],
    "another hash": [fails, (m) => (m[0].running_hash = Buffer.alloc(48).toString("base64"))],
  };
  await passes(...asked);
  for (const [what, [refuse, change]] of Object.entries(lies)) {
    mirror.lie = (path, answer) => {
      if (/\/messages\?limit=100&order=asc$/.test(path)) change(answer.messages);
      return answer;
    };
    await t.test(what, () => refuse(/./, ...asked));
  }
  mirror.lie = (path, answer) => (answer?.links?.next && (answer.links.next = "https://example.com/api/v1/x"), answer);
  await undecided(/somewhere else/, ...asked);
});

// ------------------------------------------------------------------------------------------------ texts

test("the receipt of a text passes with its seal, and only with it", async (t) => {
  const mirror = online(t);
  const kept = ["Yes.", "An answer 漢字 🐜\n", "No."].map(prepareText);
  const { root, paths } = grow(kept.map((k) => Buffer.from(k.leaf, "hex")));
  mirror.topic(T.log, ["not a record", encodeRecord("texts", { root }), encodeRecord("texts", { root: "11".repeat(32) }), encodeRecord("seal", { root })]);
  const receipt = (changes = {}, i = 1) => {
    const bytes = textReceipt(kept[i], { network: "testnet", topic: T.log, sequence: 2, index: i, path: paths[i] });
    return Buffer.from(JSON.stringify({ ...JSON.parse(bytes), ...changes }));
  };
  for (const i of kept.keys()) {
    const answer = await askText(receipt({}, i));
    assert.deepEqual([answer.result, answer.text, answer.network, answer.sequence], ["passed", kept[i].text, "testnet", 2]);
    assert.equal(inspect(receipt({}, i)).text.root, root);
  }
  const says = async (result, why, changes) => {
    const answer = await askText(receipt(changes));
    assert.equal(answer.result, result, answer.reason);
    assert.match(answer.reason, why);
  };
  await says("failed", /was changed/, { text: "An answer 漢字 🐜" });
  await says("failed", /was changed/, { salt: "22".repeat(32) });
  await says("failed", /was changed/, { index: 0 });
  await says("failed", /was changed/, { sequence: 3 });
  await says("failed", /is no seal for texts/, { sequence: 1 });
  await says("failed", /is no seal for texts/, { sequence: 4 }); // the same hash, but as the seal of proofs
  await says("no-verdict", /no message 5/, { sequence: 5 });
  await says("failed", /not a HashProve receipt/, { path: "x" });
  mirror.lie = () => null;
  assert.equal((await askText(receipt())).result, "no-verdict");

  // Neither kind passes for the other.
  assert.equal((await ask(receipt(), FULL.pins)).result, "failed");
  assert.equal((await askText(FULL.file)).result, "failed");
});

// ------------------------------------------------------------------------------------------------ the page's side of it

test("WITHIN LIMITS is never shown as a pass", async () => {
  const answers = { strict: { result: "failed", reason: "the verdict is WITHIN LIMITS" }, weaker: { result: "passed", verdict: "WITHIN LIMITS" } };
  globalThis.CHECKER = "checker.js";
  globalThis.Worker = class {
    postMessage({ id, input }) {
      queueMicrotask(() => this.onmessage({ data: { id, answer: input.options.allowWithinLimits ? answers.weaker : answers.strict, ms: 5 } }));
    }
  };
  const page = await import("../client/checker.js");
  const answer = await page.run({ proof: FULL.file, options: FULL.pins });
  assert.equal(answer.result, "close");
  assert.equal(answer.strict.result, "failed"); // what the command line says, and what the page prints as JSON
  answers.weaker = { result: "failed", reason: "the zero-knowledge proof is not valid" };
  assert.match((await page.run({ proof: FULL.file, options: FULL.pins })).reason, /not valid/);
  answers.strict = { result: "passed", verdict: "YES" };
  assert.equal((await page.run({ proof: FULL.file, options: FULL.pins })).result, "passed");
});
