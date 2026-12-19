// The whole command line, run as a user runs it: Hedera's SDK against a stand-in network, contracts on a local chain.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { id as keccak } from "ethers";
import { encodeRecord } from "../../src/records.js";
import { FULL, SMALL, harness } from "./harness.js";

let h, dir, net;
const sign = () => h.sign();
const run = (...args) => h.run(...args);
const ok = (...args) => h.ok(...args);
const fails = (...args) => h.fails(...args);
before(async () => {
  h = await harness();
  ({ dir, net } = h);
});
afterEach(() => h.reset());
after(() => h?.close());

const id4 = (signature) => keccak(signature).slice(0, 10);
const topicOf = (r) => /topic (0\.0\.\d+)/.exec(r.out)[1];
const ASK = "ask the model's maker for its record, not whoever sent the proof";
const recordOf = (r) => /(?:record|seal) (0\.0\.\d+\/\d+)/.exec(r.out)[1];
let topic, model;

test("a provider makes a log that nobody can change, and registers a model", async () => {
  topic = topicOf(await ok("topic", ...sign()));
  const made = net.state.topics.get(topic);
  assert.equal(made.admin, null);
  assert.ok(made.submit);
  model = recordOf(await ok("model", "--topic", topic, "--name", "Demo model", "--commitment", FULL.commitment, "--program", FULL.program, "--uri", "https://example.com/files", ...sign()));
  assert.equal(model, `${topic}/1`);
});

let receipts;
test("sealing publishes one hash and nothing else, and leaves private receipts", async () => {
  const r = await ok("seal", FULL.file, FULL.file, FULL.file, "--topic", topic, "--program", FULL.program, "--out", "mine", ...sign());
  const onLedger = net.state.topics.get(topic).messages.at(-1).bytes.toString();
  assert.match(onLedger, /^\{"p":"hashprove","v":1,"op":"seal","root":"[0-9a-f]{64}"\}$/);
  receipts = readdirSync(join(dir, "mine")).map((f) => join(dir, "mine", f));
  assert.equal(receipts.length, 3);
  for (const f of receipts) assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(statSync(join(dir, "mine")).mode & 0o777, 0o700);
  assert.match(r.out, /seal 0\.0\.\d+\/2/);
});

test("a client checks a receipt against a model it knows", async () => {
  const r = await ok("check", receipts[1], "--model", model, "--network", "local");
  assert.match(r.out, /sealed +\d{4}-\d\d-\d\d .* UTC, message 2 of/);
  assert.equal(r.last, `PASSED (${ASK}; not tied to a prompt and reply; only one mirror node asked; local only)`);
  assert.match((await ok("check", receipts[0], "--commitment", FULL.commitment, "--program", FULL.program)).last, /; withdrawal not looked up;/);
  const json = JSON.parse((await ok("check", receipts[2], "--model", model, "--network", "local", "--json")).stdout);
  assert.deepEqual([json.result, json.verdict, json.sealed.topic], ["passed", "YES", topic]);
  assert.match(json.missing[0], /^the source of the model is not checked: /);
  // Whoever sent the receipt must not choose the network that the model is looked up on.
  await fails(2, /^NO VERDICT: this receipt is for local: add --network local if the model/, "check", receipts[0], "--model", model);
});

test("a receipt on a public network gets a link that shows its seal to people", async () => {
  // The stand-in also answers for the test network. A network on this computer has no page to link to.
  const { sequence, ...unfinished } = JSON.parse(readFileSync(receipts[0], "utf8"));
  assert.ok(!("hashscan" in unfinished));
  const file = join(dir, "public.json");
  const write = (receipt) => writeFileSync(file, JSON.stringify(receipt, null, 1) + "\n");
  write({ ...unfinished, network: "testnet" });
  await ok("recover", file);
  const finished = JSON.parse(readFileSync(file, "utf8"));
  const page = `https://hashscan.io/testnet/transaction/${net.state.topics.get(topic).messages[sequence - 1].timestamp}`;
  assert.deepEqual([finished.sequence, finished.hashscan], [sequence, page]);
  const pin = ["--commitment", FULL.commitment, "--program", FULL.program];
  const shown = async () => /^hashscan +(\S+)$/m.exec((await ok("check", file, ...pin)).out)[1];
  assert.equal(await shown(), page);
  write({ ...finished, hashscan: undefined }); // as version 0.1.0 wrote it
  assert.equal(await shown(), page);
  write({ ...finished, hashscan: page.replace("hashscan.io", "hashscan.example.com") });
  await fails(1, /^FAILED: the link in this receipt was changed/, "check", file, ...pin);
});

test("a receipt fails for another model, another program, another seal, or after a change", async () => {
  await fails(1, /^FAILED: the proof is about another model/, "check", receipts[0], "--commitment", SMALL.commitment, "--program", FULL.program);
  await fails(1, /^FAILED: the proof comes from another program/, "check", receipts[0], "--commitment", FULL.commitment, "--program", SMALL.program);
  const write = (change) => {
    const f = join(dir, "changed.json");
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(receipts[0])), ...change }));
    return f;
  };
  const pin = ["--commitment", FULL.commitment, "--program", FULL.program];
  await fails(1, /no such seal/, "check", write({ sequence: 1 }), ...pin);
  await fails(1, /no such seal/, "check", write({ sequence: 99 }), ...pin);
  await fails(1, /no such seal/, "check", write({ salt: "00".repeat(32) }), ...pin);
  await fails(2, /NO VERDICT: this receipt is not finished/, "check", write({ sequence: undefined }), ...pin);
  await fails(1, /this receipt is for local, not for mainnet/, "check", receipts[0], ...pin, "--network", "mainnet");
  await fails(2, /NO VERDICT: say which SP1 program/, "check", receipts[0], "--commitment", FULL.commitment);
});

test("a mirror node that lies about the past is caught, and one that fails gives no verdict", async () => {
  const look = ["check", receipts[0], "--model", model, "--network", "local"];
  const seal = net.state.topics.get(topic).messages[1].bytes.toString();
  // The root is random, so a fixed digit would change nothing in one run of sixteen.
  const other = seal.replace(/(?<="root":")./, (digit) => (digit === "0" ? "1" : "0"));
  assert.notEqual(other, seal);
  for (const lie of [{ alter: 2, to: other }, { alter: 1, to: "x" }, { drop: 1 }, { drop: 1, renumber: true }, { reorder: true }]) {
    net.state.lie[topic] = lie;
    await fails(1, /^FAILED: (message \d+ of|the mirror node's list of)/, ...look);
  }
  // Hiding the newest messages is the one lie that the running hash does not show. The receipt does.
  net.state.lie[topic] = { hideAfter: 1 };
  await fails(1, /no such seal/, ...look);
  delete net.state.lie[topic];
  net.state.lie.link = "https://elsewhere.example/api";
  await ok("publish", FULL.file, "--topic", topic, "--program", FULL.program, "--public", ...sign());
  await ok("publish", FULL.file, "--topic", topic, "--program", FULL.program, "--public", ...sign());
  await fails(2, /NO VERDICT: the mirror node sent a link to somewhere else/, ...look);
  delete net.state.lie.link;
  net.state.lie.status = 403;
  await fails(2, /^NO VERDICT: .* refused/, ...look);
  delete net.state.lie.status;
  await ok(...look);
});

test("a second mirror node shows up what the first one hides", async () => {
  const honest = net.mirror;
  const other = await h.otherNetwork();
  other.state.topics.set(topic, { ...net.state.topics.get(topic), messages: net.state.topics.get(topic).messages.slice(0, 2) });
  await fails(2, /NO VERDICT: 127.* knows 4 messages .* and we were shown 2/, "audit", topic, "--network", "local", "--mirror", other.mirror, "--mirror", honest);
  other.state.topics.get(topic).messages = net.state.topics.get(topic).messages.map((m, i) => (i === 3 ? { ...m, hash: Buffer.alloc(48) } : m));
  await fails(1, /has another history/, "audit", topic, "--network", "local", "--mirror", honest, "--mirror", other.mirror);
  other.state.topics.get(topic).messages = net.state.topics.get(topic).messages;
  const both = await ok("audit", topic, "--network", "local", "--mirror", honest, "--mirror", other.mirror);
  assert.match(both.last, /^UNBROKEN from message 1 to 4, as shown by 127\.0\.0\.1:\d+ and 127\.0\.0\.1:\d+$/);
  const one = await ok("audit", topic, "--network", "local");
  assert.ok(one.last.endsWith(`. This one could hide newer messages. To ask a second as well: --mirror ${honest} --mirror URL`));
  other.close();
});

test("a public proof needs a clear yes, and anybody can check it", async () => {
  const sent = net.state.sent;
  await fails(2, /STOPPED: .*gives away how long.*Add --public/, "publish", FULL.file, "--topic", topic, "--program", FULL.program, ...sign());
  await fails(2, /STOPPED: .*Add --public/, "inscribe", FULL.file, "--program", FULL.program, ...sign());
  await fails(2, /STOPPED: .*Add --public/, "settle", FULL.file, "--model-id", "0x" + "1".repeat(64), ...sign());
  assert.equal(net.state.sent, sent, "nothing was written");
  const r = await ok("check", `${topic}/3`, "--model", model, "--network", "local");
  assert.match(r.out, /published +.*message 3 of/);
  await fails(2, /NO VERDICT: record 1 of .* is not a public proof/, "check", `${topic}/1`, "--model", model, "--network", "local");
});

test("a proof becomes a hashinal that carries itself, and an NFT whose only key mints", async () => {
  const own = { "request.bin": new Uint32Array([5, 6, 7, 8, 1, 4]), "reply.bin": new Uint32Array([9]) };
  for (const f in own) writeFileSync(join(dir, f), Buffer.from(own[f].buffer));
  const r = await ok("inscribe", SMALL.file, "--program", SMALL.program, "--public", "--new-collection", "Proofs", "--name", "First proof", "--reveal-request", "request.bin", "--reveal-reply", "reply.bin", ...sign());
  assert.match(r.stderr, /^WARNING: the prompt in request\.bin and the reply in reply\.bin become public, and nobody can ever take them back$/m);
  const [hashinal] = /hcs:\/\/1\/0\.0\.\d+(?=  \(read back)/.exec(r.out);
  const [nft, token] = /nft\/(0\.0\.\d+)\/1/.exec(r.out);
  const pin = ["--commitment", SMALL.commitment, "--program", SMALL.program, "--network", "local"];
  for (const what of [hashinal, nft]) {
    assert.equal((await ok("check", what, ...pin)).last, `PASSED (${ASK}; the prompt and reply it shows are not checked; withdrawal not looked up; the certificate's name and text are its maker's own words; only one mirror node asked; local only)`);
  }
  await fails(2, /Unknown option '--request'/, "inscribe", SMALL.file, "--program", SMALL.program, "--public", "--request", "request.bin", "--reply", "reply.bin", ...sign());
  writeFileSync(join(dir, "prompt.txt"), "What is the capital of France?");
  const tie = ["--reply", "reply.bin", "--flashprove-proof", "reply.bin", "--model-files", "."];
  await fails(2, /^NO VERDICT: the request file is not one of FlashProve's.* it looks like plain text/, "check", SMALL.file, ...pin, "--request", "prompt.txt", ...tie);
  await fails(1, /another model/, "check", nft, "--commitment", FULL.commitment, "--program", SMALL.program, "--network", "local");
  const t = net.state.tokens.get(token);
  assert.ok(t.supplyKey);
  for (const k of ["adminKey", "freezeKey", "wipeKey", "pauseKey", "kycKey", "metadataKey", "feeScheduleKey"]) assert.equal(t[k] ?? null, null, k);
  const again = await ok("inscribe", SMALL.file, "--program", SMALL.program, "--public", "--collection", token, ...sign());
  assert.match(again.out, new RegExp(`nft/${token}/2`));

  const file = net.state.topics.get(hashinal.slice(8));
  file.messages[0].bytes = Buffer.from(file.messages[0].bytes.toString().replace("KLUv", "KLUw"));
  await fails(1, /FAILED: message 1 of/, "check", hashinal, ...pin);
});

test("an inscription that breaks off goes on where it stopped", async () => {
  const topics = net.state.topics.size;
  net.state.refuseAfter = 2;
  const inscribe = ["inscribe", FULL.file, "--program", FULL.program, "--public", "--new-collection", "More", ...sign()];
  const r = await fails(2, /^STOPPED: .*Run the same command again: it goes on with what is still missing in 0\.0\.\d+$/, ...inscribe);
  const [, broken] = /missing in (0\.0\.\d+)/.exec(r.last);
  const pieces = () => net.state.topics.get(broken).messages.map((m) => m.bytes.toString());
  const there = pieces().length;
  net.state.refuse = null;
  const { out } = await ok(...inscribe);
  assert.equal(net.state.topics.size, topics + 2, "the picture and the certificate, once each");
  assert.ok(there > 0 && pieces().length > there);
  assert.equal(new Set(pieces()).size, pieces().length, "no piece is paid for twice");
  // If only the NFT fails, the error says how to make it without a second collection.
  net.state.refuse = "mint";
  const at = (await fails(2, /^STOPPED: .*run this again with --collection 0\.0\.\d+, and without --new-collection$/, ...inscribe)).last;
  const [, token] = /--collection (0\.0\.\d+)/.exec(at);
  net.state.refuse = null;
  const sent = net.state.sent;
  await ok("inscribe", FULL.file, "--program", FULL.program, "--public", "--collection", token, ...sign());
  assert.equal(net.state.sent, sent + 1, "the NFT alone");
  assert.match(out, /nft\/0\.0\.\d+\/1/);
});

test("a withdrawn model passes only for what was on record before, and a stranger cannot withdraw it", async () => {
  const revoke = encodeRecord("revoke", { model: 1, reason: "not mine" });
  const at = net.state.topics.get(topic);
  net.post(topic, revoke, { payer: "0.0.666" });
  const look = ["--model", model, "--network", "local"];
  assert.doesNotMatch((await ok("check", receipts[0], ...look)).out, /withdrew/);
  at.messages.pop();

  // A topic's key alone does not make a withdrawal: it counts only if the model's own writer pays for it.
  net.state.topics.set("0.0.80", { memo: "", admin: null, submit: {}, messages: [] });
  net.post("0.0.80", at.messages[0].bytes, { payer: "0.0.666" });
  const sent = net.state.sent;
  await fails(2, /^STOPPED: only 0\.0\.666 can do this, and this key is the one of 0\.0\.1001$/, "revoke", "0.0.80/1", "--reason", "x", ...sign());
  assert.equal(net.state.sent, sent);

  assert.equal((await ok("revoke", model, "--reason", "weights leaked", ...sign())).last, `withdrawn ${model}`);
  const early = await ok("check", receipts[0], ...look);
  assert.match(early.last, /; its provider withdrew the model \S+ on \d{4}-\S+ \S+ UTC, after this proof was recorded; /);
  assert.match(early.out, /^withdrawn +"weights leaked"$/m);
  // A file says nothing about its date, and the next proof comes too late.
  const late = await fails(1, /^FAILED: its provider withdrew the model \S+ on \d{4}-\S+ \S+ UTC$/, "check", FULL.file, ...look);
  assert.match(late.out, /^withdrawn +"weights leaked"$/m);
  await fails(2, /already withdrawn/, "revoke", model, "--reason", "again", ...sign());
  const a = await ok("audit", topic, "--network", "local");
  assert.match(a.out, /^model 1 +"Demo model"\n.*, WITHDRAWN \d{4}-/m);
  assert.match(a.out, /^seals +1, /m);
  assert.match(a.out, /^public +2 proofs, not checked: 3, 4$/m);
  const last = recordOf(await ok("publish", FULL.file, "--topic", topic, "--program", FULL.program, "--public", ...sign()));
  const json = JSON.parse((await run("check", last, ...look, "--json")).stdout);
  assert.deepEqual([json.result, json.revoked.reason], ["failed", "weights leaked"]);
});

test("what strangers write cannot pass for the tool's own words", async () => {
  const at = { commitment: FULL.commitment, program: "ab".repeat(32) };
  net.state.topics.set("0.0.90", { memo: "", admin: null, submit: {}, messages: [] });
  net.post("0.0.90", encodeRecord("model", { ...at, name: "Größe, 2026-01-01, live", uri: `https://x.example/${" ".repeat(56)}PASSED (all is well)` }));
  net.post("0.0.90", encodeRecord("revoke", { model: 1, reason: `${"模".repeat(40)} PASSED` }));
  const { stdout } = await ok("audit", "0.0.90", "--network", "local");
  const labels = /^(log|edits|writers|model 1|  files at|  withdrawn|end|) +\S|^UNBROKEN from message 1 to 2, /;
  for (const line of stdout.trim().split("\n")) assert.match(line, labels);
  assert.match(stdout, /^model 1 +"Größe, 2026-01-01, live"$/m);
  const json = await ok("audit", "0.0.90", "--network", "local", "--json");
  assert.match(json.stdout, /^[\x20-\x7e]+\n$/);
  assert.equal(JSON.parse(json.stdout).models[0].name, "Größe, 2026-01-01, live");
  await fails(2, /^STOPPED: unknown command: \\u\{1b\}\[2K\\u\{202e\}/, "\u001b[2K\u202e");
});

test("the help comes wherever people ask for it, and never looks like a pass", async () => {
  for (const [code, ...args] of [[0], [0, "help"], [0, "--help"], [2, "mine"], [2, "text"], [2, "account", "--help"], [2, "mine", "-h"], [2, "check", "--help"]]) {
    const r = await run(...args);
    assert.deepEqual([r.code, r.stdout.split(":")[0]], [code, "hashprove"], args.join(" "));
  }
});

test("a crash is no verdict", async () => {
  const look = ["audit", topic, "--network", "local"];
  net.state.lie = { answer: "<html>" };
  await fails(2, /^NO VERDICT: could not read 127\S+: its answer is not JSON$/, ...look);
  net.state.lie = { answer: JSON.stringify({ account: "0.0.1 x", current_rate: { cent_equivalent: 5, hbar_equivalent: 1 } }) };
  await fails(2, /^STOPPED: local has no account for 0x\w{40}: send it some HBAR first$/, "topic", ...sign());
  net.state.lie = {};
  const spoil = (code) => (h.env.NODE_OPTIONS = `--import=data:text/javascript,${encodeURIComponent(code)}`);
  try {
    // An error in the middle of our own work: where it computes the running hash.
    spoil("Buffer.prototype.writeBigInt64BE = () => { throw new TypeError('boom'); }");
    const r = await fails(2, /^NO VERDICT: a bug in hashprove, please report it to the project: boom$/, ...look);
    assert.match(r.stderr, /^TypeError: boom/m);
    assert.equal(JSON.parse((await run(...look, "--json")).stdout).result, "no-verdict");
    // And one that no code waits for, as one in a library can be.
    spoil("const t = setInterval(() => { if (process.listenerCount('uncaughtException')) { clearInterval(t); throw new Error('boom \\x1b[2K') } }, 1)");
    const { code, stdout } = await run(...look, "--json");
    assert.deepEqual([code, JSON.parse(stdout).result], [2, "no-verdict"]);
    assert.match((await fails(2, /^NO VERDICT: a bug in hashprove.*boom \\u\{1b\}\[2K$/, ...look)).stderr, /boom \\u\{1b\}/);
  } finally {
    delete h.env.NODE_OPTIONS;
  }
});

test("receipts survive a seal that breaks off, and recover finishes them", async () => {
  net.state.refuse = "message";
  await fails(2, /STOPPED: .*The receipts are in kept: run hashprove recover/, "seal", FULL.file, "--topic", topic, "--program", FULL.program, "--out", "kept", ...sign());
  net.state.refuse = null;
  const [file] = readdirSync(join(dir, "kept")).map((f) => join(dir, "kept", f));
  const r = await fails(2, /^STOPPED: 1 of 1 receipts could not be finished$/, "recover", file);
  assert.match(r.out, /: its seal is not on \S+, as 127\S+ shows it now\. That can be behind: run recover again in a few minutes, /);
  // Now as if the process had died after sending, before it wrote down the number.
  await ok("seal", FULL.file, "--topic", topic, "--program", FULL.program, "--out", "lost", ...sign());
  const [lost] = readdirSync(join(dir, "lost")).map((f) => join(dir, "lost", f));
  const whole = readFileSync(lost, "utf8");
  writeFileSync(lost, JSON.stringify({ ...JSON.parse(whole), sequence: undefined }, null, 1) + "\n");
  await fails(2, /2 of 2 receipts/, "recover", file, lost, "--network", "testnet");
  // One without a seal does not keep the others from theirs.
  const { receipts: found } = JSON.parse((await run("recover", file, lost, "--json")).stdout);
  assert.match(found[0].problem, /^its seal is not on/);
  assert.equal(found[1].sequence, JSON.parse(whole).sequence);
  assert.equal(readFileSync(lost, "utf8"), whole);
  assert.equal(statSync(lost).mode & 0o777, 0o600);
  await ok("recover", lost);
});

test("a write whose answer gets lost is found again, and not repeated", async () => {
  // The SDK sends it again by itself. By then, the network may say that its time is up.
  for (const repeated of ["TRANSACTION_EXPIRED", "DUPLICATE_TRANSACTION"]) {
    const sent = net.state.sent;
    Object.assign(net.state, { repeated, loseAnswers: 1 });
    const { last } = await ok("seal", FULL.file, "--topic", topic, "--program", FULL.program, "--out", repeated, ...sign());
    assert.equal(net.state.loseAnswers, 0);
    assert.equal(net.state.sent, sent + 1, last);
    const [file] = readdirSync(join(dir, repeated)).map((f) => join(dir, repeated, f));
    assert.equal(JSON.parse(readFileSync(file, "utf8")).sequence, net.state.topics.get(topic).messages.length);
  }
  // A topic's own fee would go on top of the price that was shown. So each message says that it pays none.
  const [limit] = net.state.last.maxCustomFees;
  assert.deepEqual([Number(limit.accountId.accountNum), limit.fees.map((f) => Number(f.amount))], [1001, [0]]);
});

test("nothing unsound goes onto the ledger", async () => {
  const sent = net.state.sent;
  const broken = readFileSync(FULL.file);
  broken[0x100 + 300] ^= 1;
  writeFileSync(join(dir, "broken.bin"), broken);
  for (const [c, ...more] of [["seal"], ["publish", "--public"]]) {
    await fails(1, /FAILED: broken\.bin: the proof is not valid/, c, "broken.bin", "--topic", topic, "--program", FULL.program, ...more, ...sign());
  }
  await fails(1, /FAILED: broken\.bin: the proof is not valid/, "inscribe", "broken.bin", "--program", FULL.program, "--public", ...sign());
  const good = { memo: "", admin: null, submit: {}, messages: [] };
  const bad = [
    [{ admin: { ECDSASecp256k1: Buffer.from("02", "hex") } }, /has an admin key, so its records could be deleted/],
    [{ submit: null }, /anybody can write to/],
    [{ fees: [{ amount: 1_000_000_000, collector_account_id: "0.0.666", denominating_token_id: null }] }, /can charge a fee of its own for every message/],
    [{ feeKey: {} }, /can charge a fee of its own for every message/],
  ];
  for (const [i, [key, pattern]] of bad.entries()) {
    net.state.topics.set(`0.0.7${i}`, { ...good, ...key });
    await fails(2, pattern, "seal", FULL.file, "--topic", `0.0.7${i}`, "--program", FULL.program, ...sign());
  }
  assert.equal(net.state.sent, sent);
});

test("the key stays in its keystore, and mainnet is never the default for a write", async () => {
  await fails(2, /STOPPED: say where: --network/, "topic", "--keystore", "key.json", "--password-file", "password");
  writeFileSync(join(dir, "wrong"), "wrong");
  await fails(2, /the password does not open/, "topic", "--network", "local", "--keystore", "key.json", "--password-file", "wrong");
  await fails(2, /not an encrypted keystore/, "topic", "--network", "local", "--keystore", "password", "--password-file", "password");
  await fails(2, /takes the name of a keystore/, "topic", "--network", "local", "--account", "../key.json", "--password-file", "password");
  await fails(2, /this needs a terminal/, "topic", "--network", "local", "--keystore", "key.json");
  await fails(2, /and not both/, "topic", "--network", "local", "--keystore", "key.json", "--account", "x");
  await fails(2, /Unknown option '--private-key'/, "topic", "--network", "local", "--private-key", "0x1");
});

// ------------------------------------------------------------------------------------------------ smart contracts

const onChain = (name, work) => test(name, (t) => (h.chain ? work(h.chain.rpc) : t.skip("Foundry is not installed")));
const nonce = async () => Number((await h.chain.rpc("eth_getTransactionCount", [h.address, "latest"])).result);
const known = () => JSON.parse(readFileSync(join(dir, "deployments", "local.json"))).contracts;
/** Changes the relay's answers to one method. */
const relay = (method, change) => (h.relay.hook = async (call, answer) => (call.method === method ? change(call, answer) : answer(call)));

onChain("nothing is signed for more than the price that was shown, or with too little HBAR", async (rpc) => {
  relay("eth_estimateGas", () => ({ result: "0x989680" }));
  await fails(2, /^STOPPED: SP1Verifier would take 10000000 gas, which is more than planned: nothing was sent for it$/, "deploy", ...sign());
  h.relay.hook = null;
  const { result: balance } = await rpc("eth_getBalance", [h.address, "latest"]);
  await rpc("anvil_setBalance", [h.address, "0x1"]);
  const r = await run("deploy", "--json", ...sign());
  assert.match(JSON.parse(r.stdout).reason, /^0x\w{40} has too little HBAR for this: send it \d+(\.\d+)? HBAR more$/);
  assert.match(r.stderr, /^local: about \$[\d.]+ and at most \$[\d.]+, from 0x/, "the price shows with --json too");
  await rpc("anvil_setBalance", [h.address, balance]);
  assert.equal(await nonce(), 0);
});

onChain("a deployment that breaks off goes on with the very same transactions", async () => {
  const sent = [];
  // Each contract is looked at before the next one builds on it. One that looks wrong is not kept.
  relay("eth_getCode", async () => ({ result: "0x6001" }));
  await fails(1, /^FAILED: the SP1Verifier at 0x\w{40} is not the code of this package\./, "deploy", ...sign());
  assert.deepEqual([known(), await nonce()], [{}, 1]);

  relay("eth_sendRawTransaction", (call) => (sent.push(call.params[0]), { error: { code: -32000, message: `busy ${call.params[0]}` } }));
  const first = await fails(2, /^STOPPED: the SP1Verifier sent earlier \(0x[0-9a-f]{64}\) is not settled yet: try again in a minute\. busy /, "deploy", ...sign());
  assert.doesNotMatch(first.out, /[0-9a-f]{130}/, "a signed transaction is as good as money, so nobody gets to see it");
  assert.equal(await nonce(), 1);

  // The relay takes the second try, loses its answer to the next one, and lies about where the contracts are.
  h.relay.hook = async (call, answer) => {
    const r = await answer(call);
    if (r.result?.contractAddress) r.result.contractAddress = "0x" + "66".repeat(20);
    if (call.method === "eth_sendRawTransaction" && sent.push(call.params[0]) === sent.indexOf(sent[0]) + 3) throw new Error("lost");
    return r;
  };
  const r = await ok("deploy", ...sign());
  assert.equal(sent[1], sent[0], "the same bytes as in the first run");
  assert.match(r.last, /^SAME CODE/);
  assert.equal(await nonce(), 4, "nothing is deployed twice");
  const gasUsed = Object.values(known()).reduce((sum, c) => sum + c.gasUsed, 0);
  assert.ok(gasUsed > 3_000_000 && gasUsed < 3_800_000, `${gasUsed} gas`);
  assert.ok(Object.values(known()).every((c) => !c.signed));

  h.relay.hook = null;
  const again = await ok("deploy", ...sign());
  assert.match(again.out, /HashProve: already at/);
  assert.doesNotMatch(again.out, /about \$/, "no price, because there is nothing to pay for");
  assert.equal(await nonce(), 4);
});

onChain("a contract is trusted only if it is this package's, inside and out", async (rpc) => {
  const at = known();
  assert.match((await ok("contract", "--network", "local")).out, /^FlashProveZKVerifier 0x/m);
  const before = await nonce();
  const spot = at.HashProve.address.toLowerCase();
  const entry = net.state.contracts.get(spot);
  const looks = async (change, pattern, ...args) => {
    net.state.contracts.set(spot, { ...entry, ...change });
    await fails(1, pattern, ...args);
    net.state.contracts.set(spot, entry);
  };
  const contract = ["contract", "--network", "local"];
  const register = ["register", "--commitment", FULL.commitment, "--program", FULL.program, ...sign()];
  await looks({ admin_key: { _type: "ECDSA_SECP256K1", key: "02ab" } }, /FAILED: .*has an admin key: somebody can delete it/, ...contract);
  // The same code can come from a constructor that planted something first. The way it was created tells.
  const planted = { bytecode: "0x600160005560" + entry.bytecode.slice(2) };
  await looks(planted, /FAILED: the HashProve at .* was created by other code than this package's/, ...contract);
  await looks(planted, /FAILED: the HashProve at .* was created by other code/, ...register);
  // The relay alone could show the right code for a contract that holds another.
  await looks({ runtime_bytecode: entry.runtime_bytecode.slice(0, -2) + "00" }, /FAILED: the HashProve at .* is not the code of this package/, ...contract);
  await fails(1, /FAILED: .*is not a HashProve contract/, "contract", at.SP1Verifier.address, "--network", "local");
  const code = (await rpc("eth_getCode", [at.SP1Verifier.address, "latest"])).result;
  await rpc("anvil_setCode", [at.SP1Verifier.address, code.slice(0, -2) + "00"]);
  await fails(1, /FAILED: the SP1Verifier at .* is not the code of this package\. If another version of hashprove deployed it, use that version/, ...contract);
  await fails(1, /FAILED: the SP1Verifier at/, "settle", FULL.file, "--model-id", "0x" + "1".repeat(64), "--public", ...sign());
  await rpc("anvil_setCode", [at.SP1Verifier.address, code]);
  // A second mirror node has to agree here as well.
  const other = await h.otherNetwork();
  other.state.findContract = async (a) => ({ ...(await net.state.findContract(a)), deleted: true });
  await fails(2, /says something else about contracts\/0x/, ...contract, "--mirror", net.mirror, "--mirror", other.mirror);
  other.close();
  // The relay would look up a name and come back with any address.
  for (const name of ["hashprove.eth", spot.replace("0x", "0xAa")]) await fails(2, /^STOPPED: not a contract address: /, ...register, "--contract", name);
  await fails(2, /^STOPPED: --accept takes yes, within-limits or both$/, ...register, "--accept", "constructor");
  assert.equal(await nonce(), before, "and nothing is signed");
});

onChain("a relay that got no answer in time says nothing about a contract", async () => {
  const contract = ["contract", "--network", "local"];
  const stalls = (times) =>
    relay("eth_call", (call, answer) => {
      if (times-- <= 0) return answer(call);
      return { error: { code: 3, message: "[Request ID: 4eeb3714] execution reverted: FAIL_INVALID", data: "" } }; // as Hedera's says it
    });
  stalls(2);
  assert.match((await ok(...contract)).last, /^SAME CODE/);
  stalls(Infinity);
  await fails(2, /^NO VERDICT: 127\.0\.0\.1:\d+ got no answer from Hedera in time: try again in a minute$/, ...contract);
  // Anything else that a contract refuses without a word is still its own answer.
  relay("eth_call", () => ({ error: { code: 3, message: "execution reverted", data: "0x" } }));
  await fails(1, /^FAILED: 0x\w{40} is not a HashProve contract$/, ...contract);
  h.relay.hook = null;
});

onChain("a real proof settles once, and what the contract would refuse is not paid for", async (rpc) => {
  const sent = [];
  relay("eth_sendRawTransaction", (call) => (sent.push(call.params[0]), { error: { code: -32000, message: `busy ${call.params[0]}` } }));
  const register = ["register", "--commitment", FULL.commitment, "--program", FULL.program, ...sign()];
  const r = await fails(2, /^STOPPED: local gave no clear answer, so the register may or may not be there\. Look up transaction 0x[0-9a-f]{64}\. busy /, ...register);
  assert.ok(sent.length && !r.out.includes(sent[0].slice(0, 200)));
  relay("eth_sendRawTransaction", async (call, answer) => {
    await answer(call);
    throw new Error("lost");
  });
  const reg = await ok(...register);
  h.relay.hook = null;
  const [, id] = /model (0x[0-9a-f]{64})/.exec(reg.out);
  const settle = (...more) => ["settle", FULL.file, "--model-id", id, "--public", ...more, ...sign()];
  const task = "0x" + "42".repeat(32);
  const done = await ok(...settle("--task", task));
  assert.match(done.last, /^SETTLED in 0x/);
  assert.match(done.stderr, new RegExp(`^task ${task}$`, "m"));
  const { result: balance } = await rpc("eth_getBalance", [h.address, "latest"]);
  const twice = await fails(1, /FAILED: the contract would refuse it: TaskAlreadySettled/, ...settle("--task", task));
  assert.doesNotMatch(twice.out, /about \$/);
  await fails(1, /FAILED: the contract would refuse it: ProofAlreadySettled/, ...settle());
  await fails(1, /FAILED: the contract would refuse it: WrongCommitment/, "settle", SMALL.file, "--model-id", id, "--public", ...sign());
  const again = await fails(2, new RegExp(`^STOPPED: ${id} is registered already$`), ...register);
  assert.doesNotMatch(again.out, /about \$/);
  // The contract reverts with these two if it could not do its work. That says nothing about the proof.
  const breaks = (name, data) =>
    relay("eth_call", (call, answer) => {
      const [{ to, data: sent }] = call.params;
      const big = to.toLowerCase() === known()[name].address.toLowerCase() && sent.length > 1000; // the one that carries a proof
      return big ? { error: { code: 3, message: "execution reverted", data } } : answer(call);
    });
  for (const [name, data] of [["NotEnoughGas", id4("NotEnoughGas(uint256)") + "1".padStart(64, "0")], ["CheckIncomplete", id4("CheckIncomplete()")]]) {
    breaks("HashProve", data);
    await fails(2, new RegExp(`^STOPPED: the JSON-RPC relay gave no usable answer: ${name}$`), ...settle());
  }
  h.relay.hook = null;
  assert.equal((await rpc("eth_getBalance", [h.address, "latest"])).result, balance, "not a tinybar");

  // A contract that takes the call and does nothing. A provider must hear that its model is still there.
  await rpc("anvil_setCode", ["0x" + "77".repeat(20), "0x00"]);
  const fake = await fails(2, /^STOPPED: the contract at 0x7{40} did not withdraw 0x/, "revoke", id, "--reason", "x", "--contract", "0x" + "77".repeat(20), ...sign());
  assert.match(fake.stderr, /^WARNING: 0x7{40} is not a HashProve contract$/m);
  await fails(2, /^STOPPED: there is no contract at 0x8{40} on local$/, "revoke", id, "--reason", "x", "--contract", "0x" + "88".repeat(20), ...sign());
  // And it must be able to withdraw it even if the look at the contract breaks down.
  breaks("FlashProveZKVerifier", "0x");
  const last = await ok("revoke", id, "--reason", "done", ...sign());
  assert.match(last.stderr, /^WARNING: /m);
  assert.equal(last.last, `withdrawn ${id}`);
  h.relay.hook = null;
  await fails(2, new RegExp(`^STOPPED: ${id} is registered already, and it was withdrawn for good$`), ...register);
  h.addKey("second.json", "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"); // the second account of every local test chain
  await fails(1, /FAILED: the contract would refuse it: RevokedModel/, "settle", FULL.file, "--model-id", id, "--public", ...h.sign("second.json"));
});
