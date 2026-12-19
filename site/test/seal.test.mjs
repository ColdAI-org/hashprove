// Sealing on the website, from the text in the box to the receipt: the page's own code, with stand-ins for HashPack, for Hedera
// and for WalletConnect's server. Nothing here leaves this computer.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AccountId, Hbar, KeyList, PrivateKey, Timestamp, TopicCreateTransaction, TopicMessageSubmitTransaction, TransactionId } from "@hiero-ledger/sdk";
import * as HieroProto from "@hiero-ledger/proto";
import { build } from "esbuild";
import decodeQR from "qr/decode.js";
import { checkText, parseTextReceipt, prepareText, textReceipt } from "../../src/text.js";
import { fakeHedera } from "../../test/js/fake-hedera.js";
import { WALLET } from "../build.mjs";
import { openMirror } from "../client/ledger.js";
import { NotEnough, resume, seal } from "../client/sealing.js";
import { leafOf, newSalt, problemWith, receiptOf, unhex } from "../client/texts.js";
import { VALID, makeLog, writeTo } from "../client/transaction.js";
import { memory, openHashPack } from "./hashpack.mjs";
import { openRelay } from "./relay.mjs";

const ME = "0.0.1001";
const NETWORK = "testnet";
const key = PrivateKey.generateED25519(); // what HashPack makes for somebody who signs up by email

// ------------------------------------------------------------------------------------------------ the stand-ins
// All of this comes before the first test. Node ends a file when the tests that it knows of are done.

// The script for browsers writes a long diary when Node runs it.
for (const level of ["trace", "debug", "info", "log", "warn", "error"]) console[level] = () => {};
// WalletConnect's client never stops by itself, so its timers must not keep this file running. A test may also make them run faster.
let speed = 1;
for (const name of ["setInterval", "setTimeout"]) {
  const start = globalThis[name];
  globalThis[name] = (does, ms, ...args) => start(does, ms / speed, ...args).unref();
}

const folder = mkdtempSync(join(tmpdir(), "hashprove-wallet-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const wallets = join(folder, "wallet.mjs"); // the script as visitors get it
await build({ ...WALLET, entryPoints: [fileURLToPath(new URL("../client/wallet.js", import.meta.url))], bundle: true, format: "esm", minify: true, outfile: wallets, logLevel: "silent" });
const { draw, openWallet } = await import(pathToFileURL(wallets));

const relay = await openRelay();
const net = await fakeHedera({ account: ME, publicKey: key.publicKey.toStringRaw(), address: `0x${"11".repeat(20)}` });
const hashpack = await openHashPack({ relay: relay.url, node: net.node, account: ME, key, network: NETWORK });
after(async () => (await hashpack.close(), relay.close(), net.close()));

/** The page and the command line both ask the public mirror node. Here, the stand-in answers. */
const honest = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const path = String(url).replace(/^https:\/\/testnet\.mirrornode\.hedera\.com(?=\/)/, "");
  if (!path.startsWith("/")) throw new Error(`nobody may ask ${url}`);
  return honest(`${net.mirror}${path}`, options);
};

const storage = memory();
const open = () => openWallet({ project: "0".repeat(32), network: NETWORK, url: "http://localhost", relay: relay.url, storage });
const wallet = await open();

/** What a browser keeps for one visitor. */
const browser = () => {
  const logs = new Map();
  return { logs, log: (a) => logs.get(a), setLog: (a, topic) => void logs.set(a, topic), pending: (what) => void (notes.waits = what) };
};
let notes;
let told;
beforeEach(() => {
  notes = browser();
  told = [];
  Object.assign(hashpack, { asked: [], next: [], connects: true });
  relay.lost.clear();
  Object.assign(net.state, { tinybars: 100_00000000, transactions: [], since: 1_700_000_000 });
  net.state.topics.clear();
});
/** Seals a text as the page does. */
async function sealing(text, { salt = newSalt(), ...more } = {}) {
  const leaf = await leafOf(salt, text);
  const tell = (kind, request) => told.push(request ? `${kind}, shown` : kind);
  if (!wallet.accounts().length) await wallet.connect(hashpack.pair);
  const place = await seal({ network: NETWORK, mirror: openMirror(NETWORK), wallet, account: ME, leaf, notes, tell, every: 0.02, ...more });
  return receiptOf(text, salt, place);
}

// ------------------------------------------------------------------------------------------------ the texts

const TEXTS = ["Yes.", " An answer\r\nwith two lines \t", "漢字 äöü 🐜", "\uFEFFa mark at the start", '{"hashprove":"text-receipt-v1"} \\ " </script>', "\0", "ä".repeat(50_000)];
const PLACE = { network: "testnet", topic: "0.0.5001", sequence: 7, timestamp: "1800000000.000000007", index: 0, path: [] };

test("the page makes the same receipts as the command line", async () => {
  for (const text of TEXTS) {
    const salt = newSalt();
    assert.equal(salt.length, 32);
    const bytes = receiptOf(text, salt, PLACE);
    assert.equal(bytes, String(textReceipt({ text, salt: Buffer.from(salt).toString("hex") }, PLACE)));
    assert.equal(parseTextReceipt(bytes).root, await leafOf(salt, text), "with nobody else in it, the hash on Hedera is the leaf");
    assert.equal(parseTextReceipt(bytes).hashscan, "https://hashscan.io/testnet/transaction/1800000000.000000007");
  }
  assert.notDeepEqual(newSalt(), newSalt());
});

test("the page refuses the texts that the command line refuses", () => {
  const refuses = (text) => {
    try {
      prepareText(text);
      return false;
    } catch {
      return true;
    }
  };
  for (const text of [...TEXTS, "", " \n\t", "\uFEFF", "half \ud800", "\udc00", "ä".repeat(50_000) + "b", "x".repeat(100_001)]) {
    assert.equal(!!problemWith(text), refuses(text), JSON.stringify(text.slice(0, 20)));
  }
});

// ------------------------------------------------------------------------------------------------ the transactions

test("the transactions are byte for byte those of Hedera's own SDK", () => {
  const o = { payer: "0.0.7654321", start: [1_797_700_000, 7], nodes: ["0.0.3", "0.0.4", "0.0.38"], most: 205_555_556 };
  const theirs = (transaction) =>
    transaction
      .setTransactionId(new TransactionId(AccountId.fromString(o.payer), new Timestamp(...o.start)))
      .setNodeAccountIds(o.nodes.map((n) => AccountId.fromString(n)))
      .setMaxTransactionFee(Hbar.fromTinybars(o.most))
      .setTransactionValidDuration(VALID)
      .freeze()
      .toBytes();
  const same = (mine, transaction) => assert.equal(Buffer.from(mine).toString("hex"), Buffer.from(theirs(transaction)).toString("hex"));

  const one = PrivateKey.generateED25519().publicKey;
  const other = PrivateKey.generateECDSA().publicKey;
  const several = new KeyList([one, other], 1);
  const shown = [
    [one, { _type: "ED25519", key: one.toStringRaw() }],
    [other, { _type: "ECDSA_SECP256K1", key: other.toStringRaw() }],
    [several, { _type: "ProtobufEncoded", key: Buffer.from(HieroProto.proto.Key.encode(several._toProtobufKey()).finish()).toString("hex") }],
  ];
  for (const [theirKey, mirrored] of shown) {
    const log = new TopicCreateTransaction().setTopicMemo("hashprove:1").setSubmitKey(theirKey).setAutoRenewAccountId(AccountId.fromString(o.payer));
    same(makeLog(o, { memo: "hashprove:1", key: mirrored }), log);
  }
  const message = `{"p":"hashprove","v":1,"op":"texts","root":"${"ab".repeat(32)}"}`;
  same(writeTo(o, { topic: "0.0.9876543", message }), new TopicMessageSubmitTransaction().setTopicId("0.0.9876543").setMessage(message));
  assert.throws(() => makeLog(o, { memo: "", key: { _type: "Dilithium", key: "00" } }), /kind of key/);
});

// ------------------------------------------------------------------------------------------------ with HashPack

test("HashPack connects, and stays connected after the page is loaded again", async () => {
  assert.deepEqual(wallet.accounts(), []);
  hashpack.connects = false;
  await assert.rejects(wallet.connect(hashpack.pair), { message: "You declined the connection in HashPack." });
  hashpack.connects = true;
  assert.deepEqual(wallet.accounts(), []);

  assert.deepEqual(await wallet.connect(hashpack.pair), [ME]);
  const { requiredNamespaces, optionalNamespaces, proposer } = hashpack.proposal;
  assert.deepEqual(requiredNamespaces, {});
  assert.deepEqual(optionalNamespaces.hedera.methods, ["hedera_signAndExecuteTransaction"], "it asks for no more than it needs");
  assert.deepEqual(optionalNamespaces.hedera.chains, ["hedera:testnet"]);
  assert.equal(proposer.metadata.name, "HashProve");

  assert.deepEqual((await open()).accounts(), [ME]);
  const main = await openWallet({ project: "0".repeat(32), network: "mainnet", url: "http://localhost", relay: relay.url, storage });
  assert.deepEqual(main.accounts(), [], "an account of the test network is none on the main network");
});

test("the page gives up when something blocks WalletConnect", async () => {
  const blocked = { project: "0".repeat(32), network: NETWORK, url: "http://localhost", relay: "ws://127.0.0.1:1", storage: memory(), patience: 500 };
  speed = 50; // their client gives up after 15 seconds, and then begins again
  const before = process.cpuUsage();
  await assert.rejects(openWallet(blocked).then((w) => w.connect(assert.fail)), /could not reach relay\.walletconnect\.org.*firewall/);
  for (let i = 0; i < 30; i++) await new Promise((done) => setTimeout(done, 2_500)); // 75 of its seconds
  speed = 1;
  assert.ok(process.cpuUsage(before).user < 1e6, "it goes on trying, but does not keep the browser busy");
});

test("the code on the page is the one that HashPack has to scan", async () => {
  const uri = `wc:${"ab".repeat(32)}@2?relay-protocol=irn&symKey=${"cd".repeat(32)}&expiryTimestamp=1800000300&methods=wc_sessionPropose`;
  const { size, path } = draw(uri);
  const SCALE = 4;
  const picture = { width: size * SCALE, height: size * SCALE, data: new Uint8Array((size * SCALE) ** 2 * 4).fill(255) };
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let i = 0; i < SCALE ** 2; i++) {
      const at = ((Number(y) * SCALE + Math.floor(i / SCALE)) * picture.width + Number(x) * SCALE + (i % SCALE)) * 4;
      picture.data.fill(0, at, at + 3);
    }
  }
  assert.equal(decodeQR(picture), uri);
});

test("a text goes through HashPack to Hedera, and the command line takes the receipt", async () => {
  const text = "The answer is 42. Nobody else may read this.";
  const salt = newSalt();
  const receipt = await sealing(text, { salt });
  const { timestamp, topic, sequence } = await checkText(Buffer.from(receipt), {});
  assert.deepEqual([topic, sequence], [parseTextReceipt(receipt).topic, 1]);
  assert.ok(Number(timestamp) >= 1_800_000_000);
  assert.deepEqual(told, ["log", "log, shown", "seal", "seal, shown"]);

  // What the visitor signed: no more than that, and nobody else can ever touch the log.
  const [log, message] = hashpack.asked.map((a) => a.transaction);
  assert.ok(log instanceof TopicCreateTransaction && message instanceof TopicMessageSubmitTransaction);
  assert.equal(hashpack.asked.length, 2);
  assert.ok(hashpack.asked.every((a) => a.signer === `hedera:testnet:${ME}` && a.chain === "hedera:testnet"));
  assert.equal(log.adminKey, null);
  assert.equal(String(log.submitKey), String(key.publicKey));
  assert.equal(String(log.autoRenewAccountId), ME);
  assert.equal(log.topicMemo, "hashprove:1");
  assert.equal(log.maxTransactionFee.toTinybars().toNumber(), 2_00000000, "10 cents at most, at 5 cents for one HBAR");
  assert.equal(message.maxTransactionFee.toTinybars().toNumber(), 20000000, "one cent at most");
  assert.equal(Buffer.from(message.message).toString(), `{"p":"hashprove","v":1,"op":"texts","root":"${await leafOf(salt, text)}"}`);

  // The next text goes into the same log, with one approval.
  told = [];
  const next = await sealing("Another answer.");
  assert.deepEqual([(await checkText(Buffer.from(next), {})).topic, (await checkText(Buffer.from(next), {})).sequence], [topic, 2]);
  assert.deepEqual(told, ["seal", "seal, shown"]);

  // Nobody on the way can read any of it: not the text, not its fingerprint, not the account and not the log.
  const heard = JSON.stringify(relay.seen.filter(({ params }) => !params.tvf?.txHashes?.length));
  for (const secret of ["42", "Nobody else", await leafOf(salt, text), Buffer.from(salt).toString("hex")]) {
    if (secret.length > 2) assert.ok(!heard.includes(secret), `WalletConnect's server saw ${secret}`);
  }
  const clear = relay.seen.map(({ params }) => params.tvf).filter(Boolean);
  assert.deepEqual(new Set(clear.flatMap((t) => t.rpcMethods ?? [])), new Set(["hedera_signAndExecuteTransaction"]));
  assert.ok(clear.some((t) => t.txHashes?.[0]?.startsWith(`${ME}@`)), "the privacy page says that HashPack tells it the number of the transaction");
});

test("the log that the account has is used again, also by another browser", async () => {
  const receipt = await sealing("The first one.");
  const { topic } = parseTextReceipt(receipt);
  notes = browser(); // another browser, or the AI app of the same account
  hashpack.asked = [];
  assert.equal(parseTextReceipt(await sealing("The second one.")).topic, topic);
  assert.equal(hashpack.asked.length, 1);

  // A log from long ago is not on the first page of what the mirror node lists.
  const [made] = net.state.transactions;
  made.consensus_timestamp = `${1_800_000_000 - 200 * 86_400}.000000001`;
  const mirror = openMirror(NETWORK);
  assert.equal(await mirror.findLog({ ...(await mirror.account(ME)), since: 0 }), null, "nothing is older than HashProve itself");
});

test("an old log is found by turning the pages, and a stranger's or a changed one is not", async () => {
  const mirror = openMirror(NETWORK);
  const submit = { ed25519: Buffer.from(key.publicKey.toBytesRaw()) };
  const stranger = { ed25519: Buffer.from(PrivateKey.generateED25519().publicKey.toBytesRaw()) };
  const DAY = 86_400;
  const add = (topic, seconds, over = {}) => {
    net.state.topics.set(topic, { memo: "hashprove:1", admin: null, submit, messages: [], ...over });
    net.state.transactions.push({ transaction_id: `${ME}-${seconds}-000000001`, name: "CONSENSUSCREATETOPIC", entity_id: topic, result: "SUCCESS", consensus_timestamp: `${seconds}.000000001`, nonce: 0, scheduled: false });
  };
  const account = { id: ME, key: { _type: "ED25519", key: key.publicKey.toStringRaw() }, since: 0 };
  const first = 1_797_638_400; // HashProve's first day
  const now = 1_800_000_000; // where the stand-in's clock begins
  add("0.0.6001", first + 2 * DAY);
  add("0.0.6002", now - 5, { memo: "something else" });
  add("0.0.6003", now - 4, { admin: submit });
  add("0.0.6004", now - 3, { submit: stranger });
  add("0.0.6005", now - 2, { fees: [{ amount: 1 }] });
  add("0.0.6006", now - 1, { feeKey: submit });
  add("0.0.6007", now - 1, { deleted: true });
  add("0.0.6008", now - 1, { submit: null });
  assert.equal(await mirror.findLog(account), "0.0.6001");
  for (const remembered of ["0.0.6002", "0.0.6003", "0.0.6004", "0.0.6005", "0.0.6006", "0.0.6007", "0.0.6008", "0.0.9999"]) {
    assert.equal(await mirror.findLog(account, remembered), "0.0.6001", `${remembered} is none`);
  }
  add("0.0.6009", now - 100);
  assert.equal(await mirror.findLog(account), "0.0.6009", "the newest one counts");
  assert.equal(await mirror.findLog(account, "0.0.6001"), "0.0.6001", "and the one that this browser knows comes first");
});

test("what is declined in HashPack is not sealed", async () => {
  hashpack.next = ["decline"];
  await assert.rejects(sealing("No."), { message: "You declined it in HashPack." });
  assert.equal(net.state.transactions.length, 0);
  assert.equal(notes.logs.size, 0);

  hashpack.next = ["approve", "decline"];
  await assert.rejects(sealing("No."), { message: "You declined it in HashPack." });
  const [topic] = net.state.topics.keys();
  assert.equal(net.state.topics.get(topic).messages.length, 0);
  assert.equal(notes.log(ME), topic, "the log stays for the next text");
  assert.equal(parseTextReceipt(await sealing("Yes.")).topic, topic);
});

test("an account with too little HBAR hears so before HashPack opens", async () => {
  net.state.tinybars = 5000000;
  const problem = await sealing("Poor.").then(assert.fail, (e) => e);
  assert.ok(problem instanceof NotEnough);
  assert.deepEqual([problem.account, problem.message], [ME, "Your account 0.0.1001 has 0.05 HBAR, which is too little."]);
  assert.ok(problem.dollars > 0.02 && problem.dollars < 0.03);
  assert.equal(hashpack.asked.length, 0);
});

test("the page finds the seal when HashPack does not say that it is done", async () => {
  relay.lost.add(1109); // the answers of wallets
  const receipt = await sealing("Quiet.");
  assert.equal((await checkText(Buffer.from(receipt), {})).sequence, 1);
});

test("the page goes on where it was, after the phone has thrown it away", async () => {
  const text = "Approved while nobody looked.";
  const salt = newSalt();
  const leaf = await leafOf(salt, text);
  const mirror = openMirror(NETWORK);
  const gone = new Error("the page is gone");
  /** Loses the page as soon as HashPack shows a request. Its owner approves it all the same. */
  const lose = async (kind) => {
    const stop = new AbortController();
    const tell = (k, request) => k === kind && request && stop.abort(gone);
    await assert.rejects(sealing(text, { salt, tell, signal: stop.signal }), gone);
    return JSON.parse(JSON.stringify(notes.waits));
  };

  const log = await lose("log");
  assert.deepEqual([log.kind, log.network, log.account], ["log", NETWORK, ME]);
  assert.equal(await resume({ mirror, pending: log, notes, every: 0.02 }), null, "the log is there, and the seal is still to do");
  const [topic] = net.state.topics.keys();
  assert.equal(notes.log(ME), topic);

  const sent = await lose("seal");
  assert.deepEqual([sent.kind, sent.topic], ["seal", topic]);
  const place = await resume({ mirror, pending: sent, notes, every: 0.02 });
  const { timestamp, ...where } = place;
  assert.deepEqual(where, { network: NETWORK, topic, sequence: 1, index: 0, path: [] });
  assert.match(timestamp, /^\d+\.\d{9}$/);
  await checkText(Buffer.from(receiptOf(text, salt, place)), {});
  assert.equal(leaf, parseTextReceipt(receiptOf(text, salt, place)).root);
  assert.equal(hashpack.asked.length, 2, "nothing was asked for twice");
});

test("a request that nobody answers ends after three minutes, and so does one that Hedera refuses", async (t) => {
  hashpack.next = ["ignore"];
  const now = Date.now;
  let ahead = 0;
  t.mock.method(Date, "now", () => now() + ahead);
  const wait = () => setTimeout(() => (ahead = 200_000), 300); // once the page has begun to count
  const late = await sealing("Forgotten.", { tell: (kind, request) => request && wait() }).then(assert.fail, (e) => e);
  assert.deepEqual([late.message, late.silent], ["Nobody approved it in HashPack within three minutes.", true]);

  // HashPack shows one request after the other, so the page drops the connection, and with it the one that waits.
  await wallet.leave();
  ahead = 0;
  hashpack.next = ["ignore"];
  const tell = (kind, request) => request && net.state.transactions.push({ transaction_id: notes.waits.id, result: "INVALID_SIGNATURE", entity_id: null, nonce: 0 });
  await assert.rejects(sealing("Refused.", { tell }), { message: "Hedera did not take it: INVALID_SIGNATURE." });
  await wallet.leave();
  assert.equal((await checkText(Buffer.from(await sealing("The next one works.")), {})).sequence, 1);
});

test("a transaction carries Hedera's time, and not that of a device whose clock may be wrong", async () => {
  await sealing("On time.");
  const { seconds, nanos } = net.state.last.transactionID.transactionValidStart;
  assert.ok(Math.abs(Number(seconds) - 1_800_000_000) < 100, "the stand-in for Hedera lives in January 2027");
  assert.ok(Math.abs(Date.now() / 1000 - 1_800_000_000) > 100, "and this computer does not");
  assert.ok(nanos >= 0 && nanos < 1e9);
  assert.equal(Number(net.state.last.transactionValidDuration.seconds), 180);
});

test("the page says so when Hedera's public server does not answer", async () => {
  net.state.lie.status = 503;
  try {
    await assert.rejects(sealing("Nobody there."), { message: "Hedera’s public server did not answer (503). Try again in a minute.", unclear: true });
  } finally {
    delete net.state.lie.status;
  }
  await assert.rejects(openMirror(NETWORK).account("0.0.404"), { message: "Hedera’s test network has no account 0.0.404.", gone: true });
  assert.deepEqual([...unhex("00ff")], [0, 255]);
});

test("an account can be changed: the page forgets the old one", async () => {
  await wallet.leave();
  assert.deepEqual(wallet.accounts(), []);
  await assert.rejects(wallet.ask(ME, new Uint8Array(1)), /not connected any more/);
  assert.deepEqual((await open()).accounts(), []);
});
