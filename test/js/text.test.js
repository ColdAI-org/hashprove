// Text seals: the receipts, sealing from one's own account, and a service that does it for others.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkLink } from "../../src/hedera.js";
import { decodeRecord } from "../../src/records.js";
import { parseReceipt } from "../../src/seal.js";
import { callerOf } from "../../src/serve.js";
import { createLimit, neighbours } from "../../src/limit.js";
import { createSealer, createService } from "../../src/service.js";
import { parseTextReceipt, prepareText, textReceipt } from "../../src/text.js";
import { harness } from "./harness.js";

const PLACE = { network: "testnet", topic: "0.0.77" };
const LOCAL = ["--network", "local"];
const rejects = (pattern) => (e) => e.rejected === true && pattern.test(e.message);
const post = (path, body, headers = {}) =>
  new Request(`http://service${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

/** A sealer that writes to a list, with no waiting. */
function quick(over = {}) {
  const written = [];
  const write = async (message) => ({ sequence: written.push(message), timestamp: "1800000000.000000001" });
  return { written, seal: createSealer({ write, every: 0, first: 0, ...over }) };
}

test("one message holds many texts, and every receipt leads to its hash", async () => {
  const { written, seal } = quick();
  const kept = Array.from({ length: 5 }, (_, i) => prepareText(`Answer ${i}: 42 äöü 🐜\n`));
  const places = await Promise.all(kept.map((k) => seal(k.leaf)));
  assert.equal(written.length, 1, "five texts, one message");
  const { root } = decodeRecord({ bytes: Buffer.from(written[0]) });
  kept.forEach((k, i) => {
    const bytes = textReceipt(k, { ...PLACE, ...places[i] });
    assert.equal(parseTextReceipt(bytes).root, root);
    assert.equal(written[0].includes(k.leaf), false);
  });
  await seal(kept[0].leaf);
  assert.equal(written.length, 2, "the next one starts a new message");
});

test("a receipt with anything changed leads elsewhere, and the same text never gives the same leaf", async () => {
  const { written, seal } = quick();
  const [a, b] = [prepareText("Yes."), prepareText("Yes.")];
  assert.notEqual(a.leaf, b.leaf, "or anybody could test guesses");
  const [place] = await Promise.all([seal(a.leaf), seal(b.leaf)]);
  const { root } = decodeRecord({ bytes: Buffer.from(written[0]) });
  const receipt = JSON.parse(textReceipt(a, { ...PLACE, ...place }));
  const rootOf = (change) => parseTextReceipt(JSON.stringify({ ...receipt, ...change })).root;
  assert.equal(rootOf({}), root);
  assert.notEqual(rootOf({ text: "Yes" }), root);
  assert.notEqual(rootOf({ salt: b.salt }), root);
  assert.notEqual(rootOf({ index: 1 }), root);
  for (const bad of [{ text: 7 }, { text: "\ud800" }, { index: 2 }, { index: -1 }, { path: "x" }, { path: Array(21).fill(root) }])
    assert.throws(() => rootOf(bad), rejects(/not a HashProve receipt for a text/));
  assert.throws(() => rootOf({ network: "moon" }), rejects(/no network/));
  assert.throws(() => rootOf({ sequence: 0 }), rejects(/no message/));
  assert.throws(() => parseTextReceipt("no JSON"), rejects(/not a HashProve receipt/));
});

test("a receipt has a link that shows its seal to people, and no check accepts another one", async () => {
  const kept = prepareText("Yes.");
  const at = { ...PLACE, ...(await quick().seal(kept.leaf)) };
  const receipt = JSON.parse(textReceipt(kept, at));
  assert.equal(receipt.hashscan, `https://hashscan.io/testnet/transaction/${at.timestamp}`);
  for (const gap of [{ network: "local" }, { network: "moon" }, { timestamp: undefined }, { timestamp: "1800000000.000000001/../x" }])
    assert.ok(!("hashscan" in JSON.parse(textReceipt(kept, { ...at, ...gap }))), "there is no page to link to");
  checkLink(receipt, at.timestamp);
  checkLink({ ...receipt, hashscan: undefined }, at.timestamp); // an older one
  const others = ["https://hashscan.io.example.com/testnet/transaction/1800000000.000000001", receipt.hashscan.replace("testnet", "mainnet"), `${receipt.hashscan}1`, "", null, 7];
  for (const hashscan of others) assert.throws(() => checkLink({ ...receipt, hashscan }, at.timestamp), rejects(/^the link in this receipt was changed/));
});

test("the hash on Hedera is worked out as docs/TEXTS.md says", async () => {
  const sha = (...parts) => parts.reduce((hash, part) => hash.update(part), createHash("sha256")).digest();
  const { written, seal } = quick();
  const kept = [prepareText("First 🐜"), prepareText("Second")];
  const places = await Promise.all(kept.map((k) => seal(k.leaf)));
  const leaves = kept.map((k) => sha("\0HashProve/text-v1\0", Buffer.from(k.salt, "hex"), sha(k.text)));
  const root = sha(Buffer.from([1]), ...leaves).toString("hex");
  assert.equal(written[0].toString(), `{"p":"hashprove","v":1,"op":"texts","root":"${root}"}`);
  assert.deepEqual(places.map((p) => [p.index, p.path]), [[0, [leaves[1].toString("hex")]], [1, [leaves[0].toString("hex")]]]);
});

test("a text seal and the seal of a proof never pass for each other", async () => {
  const { written, seal } = quick();
  const kept = prepareText("No proof.");
  const receipt = textReceipt(kept, { ...PLACE, ...(await seal(kept.leaf)) });
  assert.throws(() => parseReceipt(receipt), rejects(/not a HashProve receipt/));
  assert.equal(decodeRecord({ bytes: Buffer.from(written[0]) }).op, "texts");
  assert.throws(() => parseTextReceipt(JSON.stringify({ ...JSON.parse(receipt), hashprove: "receipt-v1" })), rejects(/not a/));
});

test("what cannot be sealed is refused before anything is sent", () => {
  assert.throws(() => prepareText(""), /no text/);
  assert.throws(() => prepareText(" \n"), /no text/);
  assert.throws(() => prepareText("a\ud800"), /half a character/);
  assert.throws(() => prepareText("ä".repeat(50_001)), /100,000 bytes at most/);
  assert.ok(prepareText("ä".repeat(50_000)));
});

test("texts wait for each other, and a failed message fails them all", async () => {
  const times = [];
  let broken = false;
  const write = async () => {
    times.push(Date.now());
    if (broken) throw new Error("no HBAR left");
    return { sequence: times.length, timestamp: "1.000000001" };
  };
  const seal = createSealer({ write, every: 300, first: 20, most: 3 });
  const leaf = () => prepareText("x").leaf;
  await seal(leaf());
  await Promise.all([seal(leaf()), seal(leaf()), seal(leaf()), assert.rejects(seal(leaf()), /too many people/)]);
  assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= 290, "no two messages follow each other faster than that");
  broken = true;
  const both = await Promise.allSettled([seal(leaf()), seal(leaf())]);
  assert.deepEqual(both.map((b) => b.reason?.message), ["no HBAR left", "no HBAR left"]);
  broken = false;
  assert.equal((await seal(leaf())).sequence, 4, "and it goes on afterwards");
});

test("the service takes a fingerprint and nothing else", async () => {
  const { written, seal } = quick();
  const service = createService({ seal, place: PLACE });
  const leaf = prepareText("a secret").leaf;
  const ask = async (...args) => {
    const r = await service(post(...args), "203.0.113.1");
    return [r.status, await r.json()];
  };
  const [status, place] = await ask("/api/seal", { leaf, text: "ignored" });
  assert.deepEqual([status, place], [200, { ...PLACE, sequence: 1, timestamp: "1800000000.000000001", index: 0, path: [] }]);
  for (const bad of ["", "no JSON", "null", "7", "[]", "{}", { leaf: leaf.toUpperCase() }, { leaf: [leaf] }, { leaf, text: "x".repeat(200) }])
    assert.equal((await ask("/api/seal", bad))[0], 400);
  assert.equal(written.length, 1);
  for (const other of ["/api/account", "/api/card", "/api/constructor"]) assert.equal((await ask(other, { leaf }))[0], 404);
  assert.equal(await service(new Request("http://service/elsewhere")), null);
  assert.equal((await service(new Request("http://service/api/seal"))).status, 405);
  const health = await service(new Request("http://service/api/health"));
  assert.deepEqual(await health.json(), { ...PLACE, paid: false });
  const preflight = await service(new Request("http://service/api/seal", { method: "OPTIONS" }));
  assert.deepEqual([preflight.status, preflight.headers.get("access-control-allow-origin")], [204, "*"]);
});

test("no caller can take it all, and IPv6 gives nobody more than one share", async () => {
  let now = 0;
  const allowed = createLimit(2, 1000, () => now);
  assert.deepEqual([allowed("a"), allowed("a"), allowed("a"), allowed("b")], [true, true, false, true]);
  now = 1000;
  assert.equal(allowed("a"), true);
  assert.equal(neighbours("203.0.113.1"), "203.0.113.1");
  assert.equal(neighbours("2001:db8::1"), "2001:db8:0:0");
  assert.equal(neighbours("2001:db8::ffff:0:0:2"), "2001:db8:0:0");
  assert.equal(neighbours("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2");
  assert.equal(neighbours("::1"), "0:0:0:0");

  const { written, seal } = quick();
  const service = createService({ seal, place: PLACE });
  const { leaf } = prepareText("x");
  const ask = (ip) => service(post("/api/seal", { leaf }), ip).then((r) => r.status);
  const all = await Promise.all(Array.from({ length: 601 }, (_, n) => ask(`2001:db8::${n.toString(16)}`)));
  assert.deepEqual([all.filter((s) => s === 200).length, all[600]], [600, 429]);
  assert.equal(await ask("2001:db8:0:1::1"), 200);
  assert.equal(written.length, 2, "600 texts at once are one message, and cost as much as one");
});

test("a service forgets who called after a minute", (t) => {
  const caller = "203.0.113.7";
  const tables = new Set(); // every table that ever held the caller
  const set = Map.prototype.set;
  t.mock.method(Map.prototype, "set", function (key, value) {
    if (key === caller) tables.add(this);
    return set.call(this, key, value);
  });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.UTC(2027, 0, 15, 8) });
  createLimit(3, 60_000)(caller);
  const holds = () => [...tables].some((table) => table.has(caller));
  assert.ok(holds(), "it counts in a table");
  t.mock.timers.tick(60_000);
  assert.ok(!holds(), "nobody else asked, and it still knows the caller");
});

test("it knows who calls, and believes only the proxy's own word", () => {
  const req = (remoteAddress, told) => ({ socket: { remoteAddress }, headers: told ? { "x-forwarded-for": told } : {} });
  assert.equal(callerOf(req("::ffff:203.0.113.1")), "203.0.113.1");
  assert.equal(callerOf(req("10.0.0.1", "203.0.113.9")), "10.0.0.1", "without a proxy, the header is a stranger's claim");
  assert.equal(callerOf(req("10.0.0.1", "1.2.3.4, 203.0.113.9"), true), "203.0.113.9");
  assert.equal(callerOf(req("10.0.0.1", "2001:0DB8:0000:0000:0000:0000:0000:0001"), true), "2001:db8::1");
});

// ------------------------------------------------------------------------------------------------- from the command line
let h, server, topic, url;
const inDir = (name) => join(h.dir, name);
before(async () => {
  h = await harness();
  topic = /topic (0\.0\.\d+)/.exec((await h.ok("topic", ...h.sign())).out)[1];
  const cli = fileURLToPath(new URL("../../src/cli.js", import.meta.url));
  const args = ["serve", "--topic", topic, "--port", "0", ...h.sign()];
  server = spawn(process.execPath, [cli, ...args], { cwd: h.dir, env: h.env });
  let out = "";
  server.stdout.on("data", (d) => (out += d));
  server.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 100 && !/SERVING/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
  url = /SERVING on (http:\S+)/.exec(out)?.[1] ?? assert.fail(out);
  assert.match(out, /seals cost \$2\.60 to \$6\.92 a day at most, however many people use them/);
});
after(async () => {
  if (server) {
    const ended = new Promise((done) => server.once("exit", done));
    server.kill("SIGTERM");
    assert.equal(await ended, 0);
  }
  h?.close();
});

test("a text is sealed from one's own account, in a log that the first one makes", async () => {
  const file = (name) => writeFileSync(inDir(name), `This is ${name}.\n`);
  const { topics } = h.net.state;
  const before = new Set(topics.keys());
  file("own-1.txt");
  const r = await h.ok("text", "seal", "own-1.txt", ...h.sign());
  assert.match(r.out, /a log of your own gets made for it\. That costs extra, once/);
  assert.match(r.out, /local: about \$0\.03 and at most \$0\.11, from 0\.0\.1001/);
  assert.match(r.last, /^SEALED\. .* It does not show who or which model wrote it$/);
  const made = [...topics.keys()].filter((id) => !before.has(id));
  assert.equal(made.length, 1);
  const [own] = made;
  const receipt = JSON.parse(readFileSync(inDir("own-1.txt.seal.json"), "utf8"));
  assert.deepEqual([receipt.topic, receipt.sequence, receipt.index, receipt.path], [own, 1, 0, []]);
  assert.equal(receipt.text, "This is own-1.txt.\n", "to the byte");
  assert.equal(statSync(inDir("own-1.txt.seal.json")).mode & 0o777, 0o600);
  assert.match(topics.get(own).messages[0].bytes.toString(), /^\{"p":"hashprove","v":1,"op":"texts","root":"[0-9a-f]{64}"\}$/);
  assert.match((await h.ok("text", "check", "own-1.txt.seal.json", ...LOCAL)).last, /^UNCHANGED since/);

  file("own-2.txt");
  const second = await h.ok("text", "seal", "own-2.txt", ...h.sign());
  assert.match(second.out, /local: about \$0\.0008 and at most \$0\.01, from/);
  assert.equal(JSON.parse(readFileSync(inDir("own-2.txt.seal.json"), "utf8")).topic, own, "the next text goes to the same log");
  assert.deepEqual([topics.size, topics.get(own).messages.length], [before.size + 1, 2]);
  assert.match((await h.ok("audit", own, ...LOCAL)).out, /writers +only its key holder\n[^]*texts +2 seals for texts/);
});

test("a log that is gone, or no longer as it was made, is not used again", async () => {
  const { topics } = h.net.state;
  const folder = join(h.dir, ".hashprove");
  const [name, ...others] = readdirSync(folder);
  assert.deepEqual([name, others], ["local-0.0.1001.log", []]);
  const remembered = () => readFileSync(join(folder, name), "utf8").trim();
  let n = 0;
  const seal = async () => {
    writeFileSync(inDir(`log-${++n}.txt`), "x");
    await h.ok("text", "seal", `log-${n}.txt`, ...h.sign());
    return remembered();
  };
  const first = await seal();
  const info = topics.get(first);
  const asMade = { admin: null, submit: info.submit, feeKey: null, fees: [], deleted: false };
  for (const change of [{ admin: info.submit }, { submit: null }, { feeKey: info.submit }, { fees: [{ amount: 1 }] }, { deleted: true }]) {
    Object.assign(info, change);
    writeFileSync(join(folder, name), first);
    assert.notEqual(await seal(), first, JSON.stringify(Object.keys(change)));
    Object.assign(info, asMade);
  }
  for (const odd of ["0.0.999999", "nonsense", ""]) {
    writeFileSync(join(folder, name), odd);
    assert.match(await seal(), /^0\.0\.\d+$/);
  }
  writeFileSync(join(folder, name), first);
  assert.equal(await seal(), first);
});

test("no seal without a network, a key or an answer from it, and then nothing is written", async () => {
  writeFileSync(inDir("no.txt"), "Not sealed.");
  const seal = ["text", "seal", "no.txt"];
  await h.fails(2, /STOPPED: say where: --network testnet or --network mainnet/, ...seal);
  await h.fails(2, /there is no key to sign with\. Make one with "hashprove account --network local"/, ...seal, ...LOCAL);
  await h.fails(2, /--pay is for a service that asks for money/, ...seal, ...h.sign(), "--pay", "hbar");
  h.net.state.poor = true;
  await h.fails(2, /local did not take the message: INSUFFICIENT_PAYER_BALANCE/, ...seal, ...h.sign());
  h.reset();
  assert.throws(() => statSync(inDir("no.txt.seal.json")), { code: "ENOENT" });
  writeFileSync(inDir("empty.txt"), "");
  await h.fails(2, /there is no text to seal/, "text", "seal", "empty.txt", ...h.sign());
});

test("a service seals for somebody without a key, and only the hash becomes public", async () => {
  writeFileSync(inDir("answer.txt"), "The answer is 42.\r\n");
  const r = await h.ok("text", "seal", "answer.txt", ...LOCAL, "--service", url);
  assert.match(r.last, /^SEALED\. .* It does not show who or which model wrote it$/);
  const receipt = JSON.parse(readFileSync(inDir("answer.txt.seal.json"), "utf8"));
  assert.equal(receipt.text, "The answer is 42.\r\n", "to the byte");
  assert.equal(statSync(inDir("answer.txt.seal.json")).mode & 0o777, 0o600);
  const messages = h.net.state.topics.get(topic).messages.map((m) => m.bytes.toString());
  assert.match(messages.at(-1), /^\{"p":"hashprove","v":1,"op":"texts","root":"[0-9a-f]{64}"\}$/);
  await h.fails(2, /exists already/, "text", "seal", "answer.txt", ...LOCAL, "--service", url);
  assert.match((await h.ok("audit", topic, "--network", "local")).out, /texts +1 seals for texts/);
});

test("the check shows since when, and notices every change", async () => {
  const good = readFileSync(inDir("answer.txt.seal.json"), "utf8");
  const r = await h.ok("text", "check", "answer.txt.seal.json", ...LOCAL, "--text", "answer.txt");
  assert.match(r.last, /^UNCHANGED since 20\d\d-.* It does not show who or which model wrote it$/);
  const change = (from, to) => writeFileSync(inDir("changed.json"), good.replace(from, to));
  change("42", "43");
  await h.fails(1, /FAILED: the text or its receipt was changed/, "text", "check", "changed.json", ...LOCAL);
  writeFileSync(join(h.dir, "linked.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(h.dir, "answer.txt.seal.json"), "utf8")), hashscan: "https://hashscan.io.example.com" }));
  await h.fails(1, /FAILED: the link in this receipt was changed/, "text", "check", "linked.json", ...LOCAL);
  // The stand-in also answers for the test network, whose entries have a page on HashScan.
  writeFileSync(join(h.dir, "public.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(h.dir, "answer.txt.seal.json"), "utf8")), network: "testnet" }));
  const { out } = await h.ok("text", "check", "public.json", "--network", "testnet");
  assert.match(out, /^hashscan +https:\/\/hashscan\.io\/testnet\/transaction\/\d+\.\d{9}$/m);
  change('"sequence": 1', '"sequence": 9');
  await h.fails(2, /NO VERDICT: .* shows no message 9/, "text", "check", "changed.json", ...LOCAL);
  writeFileSync(inDir("other.txt"), "The answer is 42.\n");
  await h.fails(2, /NO VERDICT: this receipt is for local: add --network local/, "text", "check", "answer.txt.seal.json");
  await h.fails(1, /not the one in other\.txt/, "text", "check", "answer.txt.seal.json", ...LOCAL, "--text", "other.txt");
  await h.fails(1, /not a HashProve receipt/, "check", "answer.txt.seal.json", "--commitment", "0".repeat(64), "--program", "trustless-ai-1.1.1");
});

test("a service that lies about the place is found out", async (t) => {
  const { createServer } = await import("node:http");
  const liar = createServer((_, res) => res.end(JSON.stringify({ network: "local", topic, sequence: 1, index: 0, path: [] })));
  t.after(() => liar.close());
  await new Promise((ok) => liar.listen(0, "127.0.0.1", ok));
  writeFileSync(inDir("lie.txt"), "Not sealed at all.");
  await h.fails(1, /FAILED: the text or its receipt was changed/, "text", "seal", "lie.txt", ...LOCAL, "--service", `http://127.0.0.1:${liar.address().port}`);
  // The right hash, but in a record that stands for proofs.
  const receipt = JSON.parse(textReceipt(prepareText("Not in a record for texts."), { network: "local", topic, sequence: 1, index: 0, path: [] }));
  const { root } = parseTextReceipt(JSON.stringify(receipt));
  const proofs = Buffer.from(JSON.stringify({ p: "hashprove", v: 1, op: "seal", root }));
  const { sequence } = h.net.post(topic, proofs);
  writeFileSync(inDir("proofs.json"), JSON.stringify({ ...receipt, sequence }));
  await h.fails(1, /FAILED: message \d+ of \S+ is no seal for texts/, "text", "check", "proofs.json", ...LOCAL);
  writeFileSync(inDir("binary"), Buffer.from([0xff, 0xfe, 0x00]));
  await h.fails(2, /not a text file/, "text", "seal", "binary", "--service", url);
  await h.fails(2, /gave no usable answer/, "text", "seal", "lie.txt", "--out", "x.json", "--service", "http://127.0.0.1:9");
});

