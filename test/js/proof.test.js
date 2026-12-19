import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Wallet } from "ethers";
import { coverage, inputMatches, parseBundle } from "../../src/bundle.js";
import { card, certificate, parseCertificate } from "../../src/certificate.js";
import { PROGRAMS, audit, check } from "../../src/check.js";
import { encodeFile, decodeFile } from "../../src/inscription.js";
import { decodeRecord, encodeRecord } from "../../src/records.js";
import { parseReceipt, sealBatch } from "../../src/seal.js";
import { hash32, isEntityId, visible } from "../../src/util.js";
import { proofHolds } from "../../src/verify.js";
import { fakeHedera } from "./fake-hedera.js";
import { DEV_KEY, SMALL } from "./harness.js";

const fixture = (n) => readFileSync(new URL(`../../fixtures/${n}/bundle.bin`, import.meta.url));
const summary = (n) => JSON.parse(readFileSync(new URL(`../../fixtures/${n}/summary.json`, import.meta.url)));
const changed = (b, i, bit = 1) => ((b = Buffer.from(b)), (b[i] ^= bit), b);
const bad = { rejected: true };

for (const n of ["full-size", "small", "small-1.1.1"]) {
  test(`the real ${n} proof reads as its run recorded it, and holds for its program only`, async () => {
    const b = parseBundle(fixture(n));
    const s = summary(n);
    assert.deepEqual(
      [b.verdict, "0x" + b.commitment, "0x" + b.input, "0x" + b.output],
      ["YES", s.commitment_id, s.input_digest, s.output_hash],
    );
    assert.equal(await proofHolds(s.vkey.slice(2), b), true);
    const other = summary(n === "small" ? "full-size" : "small").vkey.slice(2);
    assert.equal(await proofHolds(other, b), false);
  });
}

test("every changed byte of a bundle is either refused or makes the proof fail", async () => {
  const whole = fixture("small");
  const program = summary("small").vkey.slice(2);
  for (const b of [whole, parseBundle(whole).compact]) {
    // One byte in eleven, and always the first and last: 640 proof checks would take minutes.
    for (let i = 0; i < b.length; i += i + 11 < b.length || i === b.length - 1 ? 11 : b.length - 1 - i) {
      let parsed;
      try {
        parsed = parseBundle(changed(b, i));
      } catch (e) {
        assert.equal(e.rejected, true);
        continue;
      }
      assert.equal(await proofHolds(program, parsed), false, `byte ${i} of ${b.length}`);
    }
  }
});

test("checks that run at the same time do not disturb each other", async () => {
  const [small, full] = ["small", "full-size"].map((n) => [summary(n).vkey.slice(2), parseBundle(fixture(n))]);
  const holds = [small, [full[0], small[1]], full, [small[0], full[1]], small].map(([program, b]) => proofHolds(program, b));
  assert.deepEqual(await Promise.all(holds), [true, false, true, false, true]);
});

test("bundles of any other length are refused", () => {
  const b = fixture("small");
  for (const x of [b.subarray(1), Buffer.concat([b, Buffer.from([0])]), Buffer.alloc(0), Buffer.alloc(640), Buffer.alloc(484)]) {
    assert.throws(() => parseBundle(x), bad);
  }
});

test("the input digest ties a proof to each file, and finds the right leaf table", () => {
  const dir = mkdtempSync(join(tmpdir(), "hashprove-"));
  mkdirSync(join(dir, "config"));
  mkdirSync(join(dir, "ivk", "leaf"), { recursive: true });
  const files = { "config/policy.txt": "p", "config/layout.txt": "la", "config/KL.bin": "kl!", "ivk/key.bin": "key", "ivk/leaf/0.bin": "other leaf", "ivk/leaf/7.bin": "leaf" };
  for (const f in files) writeFileSync(join(dir, f), files[f]);
  const own = { request: Buffer.from("request"), reply: Buffer.from("rply"), flashproveProof: Buffer.from("proof"), commitment: "ab".repeat(32) };
  // Spelled out once more here, after fp-pv/src/inputs.rs of the SP1 program.
  const u64 = (n) => Buffer.from(new BigUint64Array([BigInt(n)]).buffer);
  const part = (s) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);
  const expected = createHash("sha256")
    .update(Buffer.concat([Buffer.from("FlashProve/input-v1\0"), ...["p", "la", "kl!", "key", "leaf"].map(part), Buffer.from([7, 0, 0, 0]), ...["request", "rply", "proof", own.commitment].map(part)]))
    .digest("hex");
  const args = { modelFiles: dir, ...own };
  assert.equal(inputMatches(expected, args), true);
  for (const k of ["request", "reply", "flashproveProof"]) {
    assert.equal(inputMatches(expected, { ...args, [k]: changed(own[k], 0) }), false, k);
  }
  for (const f in files) {
    if (f === "ivk/leaf/0.bin") continue;
    writeFileSync(join(dir, f), files[f] + "x");
    assert.equal(inputMatches(expected, args), false, f);
    writeFileSync(join(dir, f), files[f]);
  }
  // Moving a byte from one file to the next must not go unseen.
  assert.equal(inputMatches(expected, { ...args, request: Buffer.from("requestr"), reply: Buffer.from("ply") }), false);
});

test("coverage names the checked tokens, and refuses a malformed request", () => {
  const request = (...words) => Buffer.from(new Uint32Array(words).buffer);
  const says = (covers, all) => ({ covers, all });
  assert.deepEqual(coverage(request(9, 9, 9, 9, 1, 4)), says("tokens 2 to 3 of the request's 4 (counted from 0) and the next token", false));
  assert.deepEqual(coverage(request(9, 9, 9, 9, 3, 4)), says("the next token", false));
  assert.deepEqual(coverage(request(9, 9, 9, 9, 0, 2)), says("tokens 1 to 2 of the request's 4 (counted from 0)", false));
  assert.deepEqual(coverage(request(9, 9, 9, 9, 0, 4)), says("tokens 1 to 3 of the request's 4 (counted from 0) and the next token", true));
  for (const r of [request(9, 9, 9, 9, 2, 2), request(9, 9, 9, 9, 1, 5), request(1, 1), Buffer.alloc(13)]) assert.throws(() => coverage(r));
});

test("every receipt of a batch leads to the root, and no changed one does", () => {
  const program = summary("small").vkey.slice(2);
  const b = parseBundle(fixture("small"));
  for (const size of [1, 2, 3, 7, 8]) {
    const { root, receipts } = sealBatch(program, Array(size).fill(b));
    const filled = receipts.map((r) => ({ ...r, network: "testnet", topic: "0.0.5", sequence: 1 }));
    const open = (r) => parseReceipt(JSON.stringify(r));
    for (const r of filled) {
      assert.equal(open(r).root, root);
      assert.notEqual(open({ ...r, salt: "00".repeat(32) }).root, root);
      assert.notEqual(open({ ...r, program: "11".repeat(32) }).root, root);
      assert.notEqual(open({ ...r, proof: changed(b.compact, 200).toString("base64") }).root, root);
      if (size > 1) {
        assert.notEqual(open({ ...r, index: r.index ^ 1 }).root, root);
        assert.notEqual(open({ ...r, path: r.path.slice(1), index: 0 }).root, root);
      }
    }
    assert.equal(new Set(receipts.map((r) => r.salt)).size, size, "salts are never reused");
    for (const r of [{ ...filled[0], index: 2 ** filled[0].path.length }, { ...filled[0], index: -1 }, { ...filled[0], proof: "" }, { ...filled[0], path: Array(21).fill(root) }, {}, [], null, 1,
      { ...filled[0], proof: filled[0].proof + "\n" }, { ...filled[0], network: "\u001b[2Kmainnet" }, { ...filled[0], network: "constructor" }, { ...filled[0], topic: ["0.0.5"] }]) {
      assert.throws(() => open(r), bad);
    }
  }
  assert.notEqual(sealBatch(program, [b]).root, sealBatch(program, [b]).root, "the same proof never gives the same seal");
});

test("a record counts only in its one exact spelling", () => {
  const h = "ab".repeat(32);
  const at = { sequence: 1, timestamp: "1.000000000", payer: "0.0.9" };
  const read = (s) => decodeRecord({ ...at, bytes: Buffer.from(s) });
  const seal = encodeRecord("seal", { root: h });
  assert.deepEqual(read(seal), { p: "hashprove", v: 1, op: "seal", root: h, ...at });
  const model = encodeRecord("model", { name: "Größe 7B", commitment: h, program: h, uri: "https://x.example/m" });
  assert.equal(read(model).name, "Größe 7B");
  const others = [
    seal.replace(":1", ":2"),
    seal.replace("{", "{ "),
    seal + "\n",
    seal.replace("ab", "AB"),
    seal.replace("}", `,"x":1}`),
    seal.replace(`"op"`, `"op":"revoke","op"`),
    `{"p":"hashprove","v":1,"op":["seal"],"root":"${h}"}`,
    `{"p":"hashprove","v":1,"op":"toString"}`,
    model.replace("7B", "7B\\u202e"),
    "\ufeff" + seal,
    "null", "[]", "1", "{", "",
  ];
  for (const s of others) assert.equal(read(s), null, s);
  assert.equal(read(Buffer.concat([Buffer.from(seal), Buffer.from([0xff])])), null);
  const proof = encodeRecord("proof", { program: h, proof: Buffer.alloc(484).toString("base64") });
  assert.ok(read(proof));
  assert.equal(read(proof.replace("A==", "B==")), null, "another spelling of the same bytes");
  assert.throws(() => encodeRecord("revoke", { model: 0, reason: "x" }));
});

test("names and reasons hold only what people can see", () => {
  const h = "ab".repeat(32);
  const named = (name) => encodeRecord("model", { name, commitment: h, program: h });
  for (const name of ["Größe 7B", "模型 7B", "नमस्ते", "x".repeat(60), "e\u0301", "v2 😀"]) assert.ok(named(name), name);
  const hidden = ["\u200b", "\u3164", "\u2800", "\u00a0", "\u2028", "\u202e", "\u001b[2K", "\ufe0f", "\u{e0041}", "a\u0301\u0301\u0301\u0301", "\n", "\ud800"];
  for (const name of [...hidden.map((c) => `a${c}b`), "", "x".repeat(61), "模".repeat(21)]) assert.throws(() => named(name), /all of it must show/, name);
  assert.throws(() => encodeRecord("revoke", { model: 1, reason: "x".repeat(201) }));
  assert.equal(visible("\u001b[2Ka\u202eb\u2028\r\n\u{e0041}ü😀"), "\\u{1b}[2Ka\\u{202e}b\\u{2028}\\u{d}\\u{a}\\u{e0041}ü😀");
  assert.throws(() => hash32([h], "a hash"), /must be 64 hex digits/);
  assert.equal(isEntityId(["0.0.5"]), false);
});

test("a file written as a hashinal reads back in any order, and any change is caught", () => {
  const b = parseBundle(fixture("small"));
  const program = summary("small").vkey.slice(2);
  const shown = { request: Buffer.alloc(4104, 7), reply: Buffer.from([1, 0, 0, 0]) };
  const json = Buffer.from(certificate({ bundle: b, program, image: "hcs://1/0.0.7", mime: "image/svg+xml", shown }));
  const { memo, messages } = encodeFile(json, "application/json");
  assert.ok(messages.length > 1 && messages.every((m) => Buffer.byteLength(m) <= 1024));
  const log = (over = {}) => ({ topic: "0.0.8", memo, permanent: true, guarded: true, messages: messages.map((m) => ({ bytes: Buffer.from(m) })), ...over });
  const back = parseCertificate(decodeFile(log({ messages: log().messages.reverse() })));
  assert.deepEqual([back.compact.equals(b.compact), back.program, back.request, back.reply], [true, program, shown.request, shown.reply]);
  const noise = [`{"o":${messages.length},"c":"AAAA"}`, `{"o":${messages.length + 1},"c":"="}`].map((m) => ({ bytes: Buffer.from(m) }));
  noise.push({ bytes: Buffer.from("noise") }, { bytes: Buffer.from('{"o":-1,"c":"x"}') }, { bytes: Buffer.from('{"o":0,"c":"late copy"}') });
  const whole = log().messages;
  const found = decodeFile(log({ messages: [...whole, ...noise] }));
  assert.ok(found.file.equals(json), "what is added later changes nothing");
  assert.equal(found.at, whole.at(-1), "the message that completes the file dates it");
  assert.throws(() => decodeFile(log({ permanent: false })), bad);
  assert.throws(() => decodeFile(log({ guarded: false })), bad);
  assert.throws(() => decodeFile(log({ memo: memo.replace(/^./, (c) => (c === "0" ? "1" : "0")) })), bad);
  assert.throws(() => decodeFile(log({ memo: "a picture" })), bad);
  assert.throws(() => decodeFile(log({ messages: log().messages.slice(1) })), bad);
  assert.throws(() => parseCertificate({ mime: "application/json", file: Buffer.from('{"properties":{"hashprove":{"v":1}}}') }), bad);
  const other = json.toString().replace(b.compact.toString("base64"), (p) => p + "\\n");
  assert.throws(() => parseCertificate({ mime: "application/json", file: Buffer.from(other) }), bad);
  const bomb = encodeFile(Buffer.alloc(6_000_000), "image/png");
  assert.throws(() => decodeFile(log({ memo: bomb.memo, messages: bomb.messages.map((m) => ({ bytes: Buffer.from(m) })) })), bad);
});

test("a certificate's picture depends on the proof alone", () => {
  const [a, b] = ["small", "full-size"].map((n) => parseBundle(fixture(n)));
  assert.equal(card(a), card(a));
  assert.notEqual(card(a), card(b));
});

// ------------------------------------------------------------------------------------------------ with a stand-in network

const { signingKey, address } = new Wallet(DEV_KEY);
const hedera = () => fakeHedera({ publicKey: signingKey.compressedPublicKey.slice(2), address });
/** Makes a topic with these messages. Two stand-ins that are told the same show the same. */
const write = (net, topic, texts, over) => {
  net.state.topics.set(topic, { memo: "", admin: null, submit: {}, messages: [], ...over });
  return texts.map((t) => net.post(topic, t));
};
const small = parseBundle(fixture("small"));
const key = summary("small").vkey.slice(2);
const MODEL = encodeRecord("model", { name: "Größe", commitment: small.commitment, program: key });
const PROOF = encodeRecord("proof", { program: key, proof: small.compact.toString("base64") });
const REVOKE = encodeRecord("revoke", { model: 1, reason: "weights leaked" });
const PIN = { commitment: SMALL.commitment, program: SMALL.program };
const SOURCE = "the source of the model is not checked: if it came from whoever sent the proof, this pass shows nothing";
const UNTIED = "not tied to a prompt and reply";
const ONE = "only one mirror node asked";
const THERE = "local only";

let a, b;
before(async () => ([a, b] = [await hedera(), await hedera()]));
after(() => (a?.close(), b?.close()));
const on = (...nets) => ({ network: "local", mirror: nets.map((n) => n.mirror) });
const refuses = (work, rejected, pattern) =>
  assert.rejects(work, (e) => (assert.equal(e.rejected, rejected, e.message), assert.match(e.message, pattern), true));

test("a proof counts if it was on record before its model was withdrawn", async () => {
  write(a, "0.0.7", [MODEL, PROOF]);
  // The mirror node says that this is a piece of a longer message. No running hash covers that, so it must not count.
  const { timestamp } = a.post("0.0.7", REVOKE, { chunks: 2 });
  a.post("0.0.7", PROOF);
  const o = { ...on(a), model: "0.0.7/1" };
  const early = await check("0.0.7/2", o);
  assert.deepEqual(early.model.revoked, { timestamp, reason: "weights leaked" });
  assert.match(early.missing[1], /^its provider withdrew the model 0\.0\.7\/1 on 2027-\S+ \S+ UTC, after this proof was recorded$/);
  assert.ok(!String(early.missing).includes("leaked"), "a stranger's words are data, and never part of a sentence");
  for (const late of ["0.0.7/4", SMALL.file]) {
    await assert.rejects(check(late, o), (e) => {
      assert.match(e.message, /^its provider withdrew the model 0\.0\.7\/1 on 2027-\S+ \S+ UTC$/);
      return e.rejected && e.revoked.timestamp === timestamp && e.revoked.reason === "weights leaked";
    });
  }
});

test("a pass says what it leaves open", async () => {
  write(a, "0.0.20", [MODEL, PROOF]);
  write(b, "0.0.20", []);
  for (const m of a.state.topics.get("0.0.20").messages) b.state.topics.get("0.0.20").messages.push(m);
  write(a, "0.0.21", [PROOF], { submit: null });
  write(a, "0.0.22", [PROOF], { admin: {} });
  const open = async (what, o) => (await check(what, o)).missing;
  assert.deepEqual(await open(SMALL.file, PIN), [SOURCE, UNTIED, "withdrawal not looked up"]);
  assert.deepEqual(await open("0.0.20/2", { ...on(a), model: "0.0.20/1" }), [SOURCE, UNTIED, ONE, THERE]);
  assert.deepEqual(await open("0.0.20/2", { ...on(a, b), model: "0.0.20/1" }), [SOURCE, UNTIED, THERE]);
  for (const topic of ["0.0.21", "0.0.22"]) {
    const others = `others can write to or delete the log ${topic}`;
    assert.deepEqual(await open(`${topic}/1`, { ...on(a), ...PIN }), [SOURCE, UNTIED, "withdrawal not looked up", others, ONE, THERE]);
  }
  const { [SMALL.program]: known, ...rest } = PROGRAMS;
  delete PROGRAMS[SMALL.program];
  try {
    const unknown = "its program is unknown to this package";
    assert.deepEqual(await open(SMALL.file, { ...PIN, program: key }), [SOURCE, UNTIED, "withdrawal not looked up", unknown]);
  } finally {
    Object.assign(PROGRAMS, { [SMALL.program]: known, ...rest });
  }
});

test("a certificate's words are its maker's, and a collection's metadata key can make an NFT point elsewhere", async () => {
  const json = Buffer.from(certificate({ bundle: small, program: key, image: "hcs://1/0.0.7", mime: "image/svg+xml" }));
  const { memo, messages } = encodeFile(json, "application/json");
  const written = write(a, "0.0.30", messages, { memo });
  // Whoever holds the topic's key can still write to it. That must not spoil the file, or give it a later date.
  a.post("0.0.30", `{"o":${messages.length},"c":"AAAA"}`);
  a.state.tokens.set("0.0.31", { metadataKey: {}, nfts: [Buffer.from("hcs://1/0.0.30")] });
  a.state.tokens.set("0.0.32", { nfts: [Buffer.from("hcs://1/0.0.30")] });
  const words = "the certificate's name and text are its maker's own words";
  const open = [SOURCE, UNTIED, "withdrawal not looked up", words];
  const r = await check("hcs://1/0.0.30", { ...on(a), ...PIN });
  assert.deepEqual([r.missing, r.hashinal.timestamp], [[...open, ONE, THERE], written.at(-1).timestamp]);
  assert.deepEqual((await check("nft/0.0.32/1", { ...on(a), ...PIN })).missing, [...open, ONE, THERE]);
  const elsewhere = "its collection has a metadata key, whose holder can make this NFT point elsewhere";
  assert.deepEqual((await check("nft/0.0.31/1", { ...on(a), ...PIN })).missing, [...open, elsewhere, ONE, THERE]);
  b.state.tokens.set("0.0.32", { nfts: [Buffer.from("hcs://1/0.0.7")] });
  await refuses(check("nft/0.0.32/1", { ...on(a, b), ...PIN }), false, /says something else about tokens\/0\.0\.32\/nfts\/1, and we were shown what 127/);
});

test("every further mirror node must show the same, and a busy topic raises no alarm", async () => {
  const both = (topic, over) => [a, b].map((net) => write(net, topic, [], over));
  const same = (topic, texts) => {
    for (const t of texts) b.state.topics.get(topic).messages.push(a.post(topic, t));
  };
  for (const t of ["0.0.40", "0.0.41", "0.0.42", "0.0.43", "0.0.44"]) both(t), same(t, [MODEL, PROOF]);
  const r = await audit("0.0.40", on(a, b));
  assert.deepEqual([r.mirrors, r.messages], [[a, b].map((net) => new URL(net.mirror).host), 2]);
  // Other keys for the same topic. A last message that one of them hides. And another last message.
  b.state.topics.get("0.0.41").submit = null;
  b.state.lie["0.0.42"] = { hideAfter: 1 };
  b.state.topics.get("0.0.43").messages.pop();
  b.post("0.0.43", REVOKE);
  a.state.lie["0.0.44"] = { lateBy: 1 };
  await Promise.all([
    refuses(audit("0.0.41", on(a, b)), false, /^127\S+ says something else about topics\/0\.0\.41, and we were shown what 127/),
    refuses(audit("0.0.42", on(a, b)), false, /^127\S+ does not show message 2 of 0\.0\.42, and we were shown it: try again$/),
    refuses(audit("0.0.42", on(b, a)), false, /^127\S+ knows 2 messages of 0\.0\.42, and we were shown 1: try again$/),
    refuses(audit("0.0.43", on(a, b)), true, /^127\S+ has another history of 0\.0\.43$/),
    audit("0.0.44", on(a, b)).then((r) => assert.equal(r.messages, 2, "the first one was a moment behind")),
  ]);
});

test("a list without an end gives no verdict, and neither does something that is no list", async () => {
  write(b, "0.0.50", [MODEL]);
  b.state.lie.endless = true;
  await refuses(audit("0.0.50", on(b)), false, /^the mirror node sent a list without an end$/);
  for (const list of ["messages", 5, false, { length: 1 }, [null], ["x"]]) {
    b.state.lie = { list };
    await refuses(audit("0.0.50", on(b)), false, /^the mirror node sent something that is not a list of entries$/);
  }
  b.state.lie = {};
});
