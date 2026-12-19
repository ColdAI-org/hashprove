import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  batchOf,
  decide,
  fileDigest,
  modelIn,
  modelOf,
  openReply,
  ownBatch,
  parseBatchReceipt,
  parseReply,
  parseRequests,
  sealBatches,
  verifyBatch,
} from "../../src/flashprove2.js";
import { parseBundle } from "../../src/bundle.js";
import { PROGRAMS, check as checkProof } from "../../src/check.js";
import { sha256 } from "../../src/util.js";
import { proofHolds } from "../../src/verify.js";

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const toy = at("fixtures/flashprove2/toy");
const read = (name) => readFileSync(join(toy, name));
const changed = (b, i, bit = 1) => ((b = Buffer.from(b)), (b[i] ^= bit), b);
const bad = { rejected: true };
const undecided = (message) => ({ rejected: false, message });

const pins = modelIn(toy);
const MODEL = "de923a27a5e11deb5ba46b8c70b871f5d0991a8e7ec98f3c3d0878372447fc63";
const BATCH = "416731aa8f12b0ab37f93af26b972fc5a9f7cebe9ce6d6aaf9efc778ca4267f0";
const own = JSON.parse(readFileSync(at("fixtures/flashprove2/requests")));
const receipt = JSON.parse(read("receipts"));

const temp = mkdtempSync(join(tmpdir(), "hashprove-flashprove2-"));
after(() => rmSync(temp, { recursive: true }));
let copies = 0;
/** A copy of the toy's folder, in which some files have other bytes, or are missing. */
function toyWith(files) {
  const folder = join(temp, `${copies++}`);
  cpSync(toy, folder, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    if (bytes === null) rmSync(join(folder, name));
    else writeFileSync(join(folder, name), bytes);
  }
  return folder;
}
const check = (o) => verifyBatch({ folder: toy, requests: [own], ...pins, toys: true, ...o });

// ------------------------------------------------------------------------------------------------ digests

test("digests have the values that the format's formulas give in Python", () => {
  assert.equal(fileDigest(Buffer.from("abc")), "ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d1");
  // An even and an odd length with FlashProve's special last byte.
  assert.equal(fileDigest(Buffer.from("a@")), "cbb75599b1e86d210ea502a60e5a176e2e219daf716bfb6ffc37757061f3262d");
  assert.equal(fileDigest(Buffer.from("ab@")), "615e4023bf5eebedb34ff6b40a45b34ed8d2ff90e900b1c7bd390de1b730fdd0");
  assert.equal(pins.plan, "61598a72a6b229eff0b5fc5332385fcee0fac8e9a4962eebda24eeb8cdd0501a");
  assert.equal(modelOf(pins), MODEL);
  assert.equal(batchOf(MODEL, read("proof")), BATCH);
  assert.equal(batchOf(MODEL, read("proof"), Buffer.alloc(0)), BATCH);
  const withLayout = "24dac8ed1bcc582d3cda0b1573db7824c736e8c8c03b89d39a7b2e0e7602f5f8";
  assert.equal(batchOf(MODEL, read("proof"), Buffer.from("abcd")), withLayout);
});

test("a proof with other bytes where FlashProve leaves room is no second batch", () => {
  for (const i of [0, 1, 34, 65]) assert.throws(() => batchOf(MODEL, changed(read("proof"), i)), bad);
  assert.throws(() => batchOf(MODEL, read("proof").subarray(0, 66)), bad);
  assert.notEqual(batchOf(MODEL, changed(read("proof"), 33)), BATCH);
  assert.notEqual(batchOf(MODEL, changed(read("proof"), 66)), BATCH);
});

test("the files from Anthropic are theirs, and the list of plans is the one in programs.sums", () => {
  const sum = (path) => sha256(readFileSync(at(path))).toString("hex");
  assert.equal(sum("vendor/flashprove2/fv.wasm"), "ec76ef484c4de279191b31f49f9678c2a7a3ee68b5b1dda98920ef81ef9b01fb");
  assert.equal(sum("vendor/flashprove2/run.mjs"), "cecb7b48edf180703a33ae0135e5f6ac5daac3402b30479eb990a18f3c8a1fc6");
  const list = at("programs/flashprove2/verifier/programs.sums"); // the copy that the program for contracts uses
  const made = execFileSync(process.execPath, [at("vendor/flashprove2/plans.mjs"), list], { encoding: "utf8" });
  assert.equal(made, readFileSync(at("vendor/flashprove2/plans.json"), "utf8"));
});

// ------------------------------------------------------------------------------------------------ a batch

test("Anthropic's verifier accepts their toy, and it is never called a verification", async () => {
  const r = await check();
  assert.match(r.said, /^YES: 1 clients, of which 1 passed, .* on a toy, which proves nothing/);
  delete r.said;
  const reply = { slot: 0, tokens: 4, score: { G: 0, K: 0, E: 0 }, passed: true, exact: true, bits: 7, temperature: 0 };
  const verdict = "NOT A VERIFICATION";
  assert.deepEqual(r, { accepted: true, verdict, toy: true, name: "stored", ...pins, model: MODEL, batch: BATCH, replies: [reply] });

  // Only who asks for toys gets one.
  await assert.rejects(check({ toys: undefined }), { ...bad, message: /toy/ });
});

test("a changed proof, receipt or text is refused in the verifier's own words", async () => {
  const refused = async (o, why = /^NO: /) => {
    const r = await check(o);
    assert.equal(r.accepted, false);
    assert.match(r.said, why);
    assert.equal(r.verdict ?? r.batch ?? r.replies, undefined);
  };
  const proof = read("proof");
  for (const i of [0, 40, 1_000_000]) await refused({ folder: toyWith({ proof: changed(proof, i) }) });
  await refused({ folder: toyWith({ proof: proof.subarray(0, -1) }) }, /too short/);
  for (const name of ["keep/weights.proof", "keep/safeguard.proof"]) {
    const bytes = read(name);
    await refused({ folder: toyWith({ [name]: changed(bytes, bytes.length - 1) }) });
  }
  await refused({ weights: pins.safeguard });

  const hex = (text, i) => changed(Buffer.from(text, "hex"), i).toString("hex");
  const odd = [
    { receipt: hex(receipt.receipt, 100) },
    { receipt: hex(receipt.receipt, 170) }, // a byte that the proof leaves free
    { opening: hex(receipt.opening, 50) },
    { bits: 6 },
    { score: [1, 0, 0] },
    { number: 1 },
  ];
  for (const x of odd) await refused({ folder: toyWith({ receipts: JSON.stringify({ ...receipt, ...x }) }) });
  await refused({ folder: toyWith({ receipts: "{" }) });

  for (const x of [{ prompt: [5, 7, 8] }, { reply: [0, 0, 0, 1] }, { temperature: 256 }, { seed: "12".repeat(32) }]) {
    await refused({ requests: [{ ...own, ...x }] });
  }
});

test("what can't be checked is no verdict, and the reason says what to do", async () => {
  for (const name of ["proof", "receipts", "keep/weights.names", "kit/spec"]) {
    await assert.rejects(check({ folder: toyWith({ [name]: null }) }), undecided(new RegExp(`lacks the file ${name}`)));
  }
  await assert.rejects(check({ folder: toyWith({ "proved/stored/plan": null }) }), undecided(/lacks the verifier's programs/));
  const program = "proved/stored/batch.program";
  for (const bytes of [null, changed(read(program), 5000)]) {
    await assert.rejects(check({ folder: toyWith({ [program]: bytes }) }), undecided(/gave no verdict: .*batch\.program/));
  }
  await assert.rejects(check({ requests: [] }), undecided(/no request/));
  await assert.rejects(check({ requests: [own, { ...own, prompt: [1] }] }), undecided(/request 2 has no receipt/));
  await assert.rejects(check({ requests: [{ ...own, number: 3 }] }), undecided(/request 1 has no receipt/));
});

test("only plans in Anthropic's list count, and no twin of one", async () => {
  for (const plan of ["11".repeat(32), "a0b7b5e2d072f7fead8e31da4e3defb201d669aaf7865464c38b4e933bb25db4"]) {
    await assert.rejects(check({ plan }), { ...bad, message: /not in Anthropic's list/ });
    assert.throws(() => openReply(parseReply(file({ plan })), own, { toys: true }), bad);
  }
});

test("a verifier with another checksum isn't run", async () => {
  // Through links, or the change below would hit the verifier that a link leads to.
  for (const name of ["src", "vendor"]) cpSync(at(name), join(temp, "copy", name), { recursive: true, dereference: true });
  writeFileSync(join(temp, "copy", "package.json"), '{"type": "module"}');
  const wasm = join(temp, "copy", "vendor", "flashprove2", "fv.wasm");
  const other = await import(pathToFileURL(join(temp, "copy", "src", "flashprove2.js")));
  const asked = { folder: toy, requests: [own], ...pins, toys: true };
  assert.equal((await other.verifyBatch(asked)).accepted, true);
  writeFileSync(wasm, changed(readFileSync(wasm), 400_000));
  await assert.rejects(other.verifyBatch(asked), undecided(/not the verifier that Anthropic published/));
});

test("a request finds its receipt by its number, its texts or its place", async () => {
  const others = [
    { ...receipt, number: 5, prompt: [1, 2] },
    { ...receipt, number: 6, reply: [3] },
  ];
  const receipts = [others[0], receipt, others[1]].map((x) => JSON.stringify(x)).join("\n");
  const folder = toyWith({ receipts });
  assert.equal((await check({ folder })).replies[0].slot, 0);
  assert.equal((await check({ folder, requests: [{ ...own, number: 0 }] })).replies[0].slot, 0);
  const { prompt, reply, seed, temperature, ...bare } = receipt;
  assert.equal((await check({ folder: toyWith({ receipts: JSON.stringify(bare) }) })).accepted, true);
});

test("a provider checks a batch with the texts in its own receipts", async () => {
  assert.deepEqual(await ownBatch(toy, { toys: true }), { ...pins, model: MODEL, batch: BATCH });
  await assert.rejects(ownBatch(toy), { ...bad, message: /toy/ });
  const spoilt = toyWith({ proof: changed(read("proof"), 900_000) });
  await assert.rejects(ownBatch(spoilt, { toys: true }), { ...bad, message: /Anthropic's verifier says NO: / });
});

test("the model of a folder is its one plan with the provider's two commitments", () => {
  assert.equal(pins.weights, JSON.parse(read("ids")).weights);
  assert.throws(() => modelIn(toyWith({ ids: null })), undecided(/cannot read/));
  assert.throws(() => modelIn(toyWith({ ids: "{" })), undecided(/not JSON/));
  assert.throws(() => modelIn(toyWith({ ids: '{"weights": 5}' })), undecided(/"weights" in .* must be 64 hex digits/));
  const two = toyWith({});
  cpSync(join(two, "proved/stored"), join(two, "proved/other"), { recursive: true });
  assert.deepEqual(modelIn(two), pins);
  writeFileSync(join(two, "proved/other/plan"), "another");
  assert.throws(() => modelIn(two), undecided(/holds 2/));
});

// ------------------------------------------------------------------------------------------------ requests

test("a request that can't be opened stops the check, with the reason", () => {
  const parse = (r) => parseRequests(typeof r === "string" ? r : JSON.stringify(r));
  const stops = (r, message) => assert.throws(() => parse(r), undecided(message));
  for (const key of ["cut", "unlisted", "ending", "piece"]) stops({ ...own, [key]: false }, new RegExp(`request 1 has the key "${key}"`));
  stops({ ...own, stops: undefined }, /request 1 has no "stops"/);
  stops({ ...own, limit: 3 }, /longer than its own "limit"/);
  stops({ ...own, reply: [] }, /"reply" of request 1 is empty/);
  stops({ ...own, prompt: undefined }, /"prompt" of request 1 must be token numbers/);
  stops({ ...own, prompt: [-1] }, /token numbers/);
  stops({ ...own, reply: [2 ** 32] }, /token numbers/);
  stops({ ...own, stops: "1" }, /token numbers/);
  stops({ ...own, seed: "AB".repeat(32) }, /64 small hex digits/);
  stops({ ...own, temperature: 0.5 }, /"temperature" of request 1 must be a whole number/);
  stops({ ...own, limit: 2 ** 60 }, /"limit" of request 1 must be a whole number/);
  stops("null", /not a JSON object/);
  stops(`${JSON.stringify(own)}\n{`, /request 2 is not a JSON object/);

  const [r] = parse({ ...own, stops: [9, 1, 9], extra: 3 });
  assert.deepEqual(r, { ...own, stops: [1, 9], closed: [], number: null });
  assert.deepEqual(parse(`\n${JSON.stringify(own)}\r\n\n`), parse(own));
});

// ------------------------------------------------------------------------------------------------ what a result means

const reply = (G, o) => ({ slot: 0, tokens: 100, score: { G, K: 0, E: 1 }, passed: true, exact: G === 0, bits: 0, temperature: 0, ...o });

test("exact replies are called exact, and nothing is missing", () => {
  const one = decide({ verdict: "YES", replies: [reply(0)] });
  assert.deepEqual(one, { covers: "your reply, 100 tokens: exactly what the model gives", missing: [] });
  const two = decide({ verdict: "YES", replies: [reply(0), reply(0, { temperature: 256 })] });
  assert.equal(two.covers, "your 2 replies, 200 tokens: exactly what the model gives");
  assert.deepEqual(two.missing, ["who picked the seed is not checked"]);
});

test("a score above 0 never sounds like an exact yes", () => {
  const r = { verdict: "WITHIN LIMITS", replies: [reply(0), reply(912)] };
  const message = /^the verdict is WITHIN LIMITS: close to what the model gives, and not exactly it: request 2 \(100 tokens, score 912 0 1\)/;
  assert.throws(() => decide(r), { ...bad, message });
  const allowed = { allowWithinLimits: true };
  const { covers, missing } = decide(r, allowed);
  assert.equal(covers, "your 2 replies, 200 tokens: 1 exactly what the model gives, 1 close to it");
  assert.deepEqual(missing, ["evidence and not proof, because scores are above 0", "2 replies are too few to judge"]);
  const one = decide({ ...r, replies: [reply(912)] }, allowed);
  assert.equal(one.covers, "your reply, 100 tokens: close to what the model gives");
  assert.equal(one.missing[1], "one reply is too few to judge");
  const many = decide({ ...r, replies: Array(30).fill(reply(912)) }, allowed);
  assert.equal(many.missing[1], "FlashProve's rule for groups of replies is not checked");
});

test("what doesn't count is rejected with its reason", () => {
  const rejects = (r, message) => assert.throws(() => decide(r, { allowWithinLimits: true }), { ...bad, message });
  const short = reply(0, { passed: false, exact: false });
  rejects({ verdict: "NO", replies: [short] }, /^the verdict is NO: .* not met by your reply .* This accuses nobody/);
  rejects({ verdict: "NO", replies: [reply(0), ...Array(7).fill(short)] }, /request 2 .*, request 6 \(100 tokens, score 0 0 1\) and 2 more/);
  rejects({ verdict: "NOT A VERIFICATION", replies: [reply(0)] }, /^the verdict is NOT A VERIFICATION: this is Anthropic's toy/);
  rejects({ accepted: false, said: "NO: why (src/x.rs:1:1)" }, /^Anthropic's verifier says NO: why .* Either the proof is bad, or/);
});

// ------------------------------------------------------------------------------------------------ a reply behind a bundle

/** The customer's file for the toy's reply, as its provider would write it. */
const file = (o) => {
  const { bits, receipt: r, opening } = receipt;
  return JSON.stringify({ hashprove: "flashprove2-reply-v1", ...pins, index: 0, path: [], class: 0, passed: true, bits, receipt: r, opening, ...o });
};
const open = (o, request) => {
  const { replies, ...rest } = openReply(parseReply(file(o)), { ...own, ...request }, { toys: true });
  assert.equal(replies.length, 1);
  return { ...rest, ...replies[0] };
};

const theirs = (name) => readFileSync(at(`fixtures/flashprove2-program/${name}`));

test("the first proof of the SP1 program is a real one, and it says that it proves nothing about a model", async () => {
  const { vkey } = PROGRAMS["hashprove-flashprove2-0.1.0"];
  const bundle = parseBundle(theirs("bundle.bin"));
  assert.equal(bundle.publicValues.toString("hex"), theirs("public-values.hex").toString().trim());
  assert.deepEqual([bundle.verdict, bundle.commitment], ["NOT A VERIFICATION", MODEL]);
  assert.equal(await proofHolds(vkey, bundle), true);
  assert.equal(await proofHolds(vkey, { ...bundle, proof: changed(bundle.proof, 200) }), false);
  assert.equal(await proofHolds(PROGRAMS["trustless-ai-1.1.2"].vkey, bundle), false);
  const path = at("fixtures/flashprove2-program/bundle.bin");
  await assert.rejects(checkProof(path, { commitment: MODEL, program: vkey }), { ...bad, message: /NOT A VERIFICATION/ });
});

test("the file that the SP1 program's host writes for a customer opens to the program's own public values", () => {
  const [request] = parseRequests(theirs("request.json"));
  const r = openReply(parseReply(theirs("reply.json")), request, { toys: true });
  const said = Buffer.from(theirs("public-values.hex").toString().trim(), "hex");
  assert.deepEqual([r.model, BATCH, r.root], [16, 48, 80].map((from) => said.toString("hex", from, from + 32)));
  assert.equal(r.verdict, "NOT A VERIFICATION");
  assert.equal(said[8], 4);
});

test("a reply leads to the root that the format's formulas give in Python", () => {
  const r = open();
  assert.equal(r.root, "03cd2c50bba8862c67a03069ada3d8e6a35081b418a7b3f12f878f86c1e8703f");
  assert.deepEqual([r.model, r.slot, r.tokens, r.passed, r.exact, r.bits], [MODEL, 0, 4, true, true, 7]);
  assert.equal(r.verdict, "NOT A VERIFICATION");
  const second = { index: 1, path: ["55".repeat(32), "66".repeat(32)] };
  assert.equal(open(second).root, "e76049e65f8ad56d77d70a813800831b2da2bb003ff6dbf82739c65a9d614a5d");
  const odd = open({ class: 23 }, { stops: [9, 1], closed: [3, 2], limit: undefined });
  assert.equal(odd.root, "d73777ea3136c5f3cd45283629325d318c62bd3ef77fbc1dee781746fbcb20c2");
  assert.equal(odd.passed, false);

  assert.throws(() => openReply(parseReply(file()), own), { ...bad, message: /toy/ });
  assert.equal(open({}, { number: 0 }).root, r.root);
  assert.throws(() => open({}, { number: 1 }), { ...bad, message: /number 0 of the batch/ });
});

test("whether a reply passes is worked out, and the provider's word for it doesn't count", () => {
  const cut = open({ passed: true }, { limit: 5 });
  assert.deepEqual([cut.passed, cut.exact], [false, false]);
  assert.equal(open({ passed: false }).passed, true);
  assert.equal(open({ passed: false }).root, open({ passed: true }).root);
  assert.notEqual(cut.root, open().root);

  const passed = (request) => open({}, request).passed;
  assert.equal(passed({ limit: undefined }), false, "it neither ended nor reached a limit");
  assert.equal(passed({ reply: [5, 6, 1], limit: 9 }), true, "it ended by itself");
  assert.equal(passed({ reply: [5, 1, 6], limit: 3 }), false, "it goes on behind its end");
  assert.equal(passed({ reply: [5, 6, 7], closed: [7], limit: 3 }), false, "it closes a channel at its end");
  assert.equal(passed({ seed: "f".repeat(64) }), false, "it is a piece of a longer text");
});

test("the classes that pass are those of Anthropic's own test of the rule", () => {
  const classes = (n) => {
    const request = { prompt: [1], reply: [...Array(n - 1).fill(7), 8], stops: [8], temperature: 256, limit: undefined };
    return [...Array(42).keys()].filter((kind) => open({ class: kind }, request).passed);
  };
  assert.deepEqual(classes(1), [0, 7, 14, 21, 28, 35]);
  assert.deepEqual(classes(10), [0, 7, 14, 21, 22, 28, 29, 35, 36]);
  const long = [...Array(42).keys()].filter((c) => c % 7 === 0 || (c % 7 < 6 && c >= 21));
  assert.deepEqual(classes(100), long);
  // A short reply has the same score in several classes, and the file's class is taken as it is.
  assert.deepEqual(open({ class: 1 }).score, { G: 528, K: 0, E: 0 });
  const one = (kind) => open({ class: kind }, { reply: [8], stops: [8] });
  assert.deepEqual(one(7).score, one(14).score);
  assert.notEqual(one(7).root, one(14).root);
});

test("our rule and Anthropic's verifier say the same about the toy's reply", async () => {
  const requests = [
    { limit: 4 },
    { limit: 5 },
    { limit: undefined },
    { stops: [0] },
    { closed: [0] },
    { stops: [], closed: [3] },
  ];
  for (const x of requests) {
    const ours = openReply(parseReply(file()), { ...own, ...x }, { toys: true }).replies;
    assert.deepEqual((await check({ requests: [{ ...own, ...x }] })).replies, ours);
  }
});

test("files of odd shapes are no reply files", () => {
  const deep = Array(21).fill("55".repeat(32));
  const { receipt: r, opening } = receipt;
  const shapes = [
    { hashprove: "receipt-v1" },
    { class: 42 },
    { class: -1 },
    { class: 0.5 },
    { class: "0" },
    { bits: -1 },
    { bits: 2 ** 53 },
    { index: 1 },
    { index: -1 },
    { path: deep },
    { path: "55" },
    { receipt: r.slice(1) },
    { receipt: r.slice(0, 2 * 184) },
    { receipt: changed(Buffer.from(r, "hex"), 184).toString("hex") },
    { receipt: null },
    { opening: `${opening}zz` },
  ];
  for (const x of shapes) assert.throws(() => parseReply(file(x)), bad, JSON.stringify(x).slice(0, 60));
  for (const text of ["", "null", "[]", "{"]) assert.throws(() => parseReply(text), bad);
  assert.equal(typeof open({ index: 2 ** 20 - 1, path: deep.slice(1) }).root, "string");
  assert.throws(() => open({ index: 0, path: ["55"] }), /64 hex digits/);
  assert.throws(() => open({ weights: "" }), /64 hex digits/);
});

// ------------------------------------------------------------------------------------------------ seals

const place = { network: "mainnet", topic: "0.0.1", sequence: 1, hashscan: "https://hashscan.io/mainnet/transaction/1800000000.000000001" };

test("every batch in a seal gets a receipt that leads to its root", () => {
  for (const n of [1, 2, 3, 5]) {
    const batches = Array.from({ length: n }, (_, i) => ({ ...pins, batch: sha256(`${i}`).toString("hex") }));
    const { root, receipts } = sealBatches(batches);
    receipts.forEach((r, i) => {
      const read = parseBatchReceipt(JSON.stringify({ ...r, ...place }));
      assert.deepEqual(read, { ...batches[i], model: MODEL, root, ...place });
    });
    assert.notEqual(sealBatches(batches).root, root, "salts are new each time");
  }
});

test("a batch's receipt has the root that the format's formulas give in Python, and no other shape is taken", () => {
  const salt = "07".repeat(32);
  const path = ["55".repeat(32), "66".repeat(32)];
  const good = { hashprove: "batch-receipt-v1", salt, ...pins, batch: BATCH, index: 2, path, ...place };
  const root = (o) => parseBatchReceipt(JSON.stringify({ ...good, ...o })).root;
  assert.equal(root(), "32d9e073ba758f717d562e3106314c6b72cbb8c6b2625a8cd5a639a215bcb4e4");
  assert.equal(root({ index: 0, path: [] }), "2be96fd726acdc9cf5b429b3b1252dc45a54dcf56404b688f58e8fed4d0490b5");
  for (const x of [{ salt: BATCH }, { plan: BATCH }, { weights: BATCH }, { safeguard: BATCH }, { batch: MODEL }, { index: 1 }]) {
    assert.notEqual(root(x), root());
  }
  for (const x of [{ hashprove: "receipt-v1" }, { index: 4 }, { index: "2" }, { path: {} }, { path: Array(21).fill(salt) }, { topic: 5 }, { network: null }, { network: "moon" }]) {
    assert.throws(() => root(x), bad, JSON.stringify(x).slice(0, 60));
  }
  for (const x of [{ salt: "07" }, { batch: null }, { plan: "" }, { path: [1, 2] }]) assert.throws(() => root(x), /64 hex digits/);
});
