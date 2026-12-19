// Payments for single requests with x402: who pays what, when no work is done, and when nobody is charged.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { PublicKey, Transaction } from "@hiero-ledger/sdk";
import { Wallet } from "ethers";
import { network } from "../../src/hedera.js";
import { createSealer, createService } from "../../src/service.js";
import { prepareText } from "../../src/text.js";
import { createTill, readBill, signPayment } from "../../src/x402.js";
import { harness } from "./harness.js";

const [PAYER, PAYEE, PROCESSOR] = ["0.0.1001", "0.0.2002", "0.0.800"];
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
const decode = (text) => JSON.parse(Buffer.from(text, "base64"));

/** A stand-in for the payment processor. It checks what the x402 specification for Hedera tells it to check. */
async function fakeProcessor(publicKey) {
  const key = PublicKey.fromStringECDSA(publicKey);
  const state = { asked: [], settled: new Map(), settle: null, network: "hedera:local" };
  function trouble({ accepted, payload }, wanted) {
    for (const k of ["scheme", "network", "asset", "amount", "payTo", "maxTimeoutSeconds"]) if (accepted[k] !== wanted[k]) return k;
    const tx = Transaction.fromBytes(Buffer.from(payload.transaction, "base64"));
    if (String(tx.transactionId.accountId) !== PROCESSOR || wanted.extra.feePayer !== PROCESSOR) return "fee_payer";
    const moves = [...tx.hbarTransfers].map(([who, sum]) => [String(who), String(sum.toTinybars())]).sort();
    const right = [[PAYER, `-${wanted.amount}`], [wanted.payTo, wanted.amount]];
    if (tx.tokenTransfers.size || JSON.stringify(moves) !== JSON.stringify(right)) return "transfers";
    return key.verifyTransaction(tx) ? null : "signature";
  }
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    state.asked.push(req.url);
    const answer = (value) => res.end(JSON.stringify(value));
    if (req.url === "/supported") {
      return answer({ kinds: [{ x402Version: 2, scheme: "exact", network: state.network, extra: { feePayer: PROCESSOR } }] });
    }
    const { x402Version, paymentPayload, paymentRequirements } = JSON.parse(body);
    const why = x402Version === 2 && paymentPayload.x402Version === 2 ? trouble(paymentPayload, paymentRequirements) : "version";
    if (req.url === "/verify") return answer(why ? { isValid: false, invalidReason: why } : { isValid: true, payer: PAYER });
    if (state.settle) return state.settle(answer, res, state);
    const id = String(Transaction.fromBytes(Buffer.from(paymentPayload.payload.transaction, "base64")).transactionId);
    if (why || state.settled.has(id)) return answer({ success: false, errorReason: why ?? "transaction_failed", transaction: "" });
    state.settled.set(id, paymentRequirements);
    answer({ success: true, transaction: id, network: state.network, payer: PAYER });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return Object.assign(state, { url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() });
}

let h, processor, net, wallet;
const mirrors = () => [h.net.mirror];
const payee = (over) => ({ account: PAYEE, evm_address: "0x" + "22".repeat(20), deleted: false, receiver_sig_required: false, ...over });
before(async () => {
  h = await harness();
  wallet = await Wallet.fromEncryptedJson(readFileSync(join(h.dir, "key.json"), "utf8"), readFileSync(join(h.dir, "password"), "utf8").trim());
  processor = await fakeProcessor(wallet.signingKey.compressedPublicKey.slice(2));
  h.net.state.accounts.set(PAYEE, payee());
  net = network("local", mirrors());
});
after(() => (processor?.stop(), h?.close()));

/** A service that takes payments, with a list in place of Hedera. */
async function shop(write = async () => {}) {
  const written = [];
  const till = await createTill({ net, payTo: PAYEE, price: 0.001, processor: processor.url });
  const seal = createSealer({
    write: async (message) => (await write(), { sequence: written.push(message), timestamp: "1800000000.000000001" }),
    every: 0,
    first: 0,
  });
  const service = createService({ seal, place: { network: "local", topic: "0.0.77" }, till });
  const ask = async (payment, caller = "203.0.113.1") => {
    const headers = payment ? { "payment-signature": payment } : {};
    const body = JSON.stringify({ leaf: prepareText("x").leaf });
    const r = await service(new Request("https://api.example/api/seal", { method: "POST", headers, body }), caller);
    return { status: r.status, body: await r.json(), bill: r.headers.get("payment-required"), paid: r.headers.get("payment-response"), headers: r.headers };
  };
  processor.asked.length = 0;
  return { ask, written };
}
const sign = async (bill) => signPayment(await readBill(bill, "hbar", mirrors()), wallet);

test("every text comes with a bill, and one payment buys one seal", async () => {
  const { ask, written } = await shop();
  const first = await ask();
  assert.deepEqual([first.status, first.body], [402, { error: "every text costs something here" }]);
  const bill = decode(first.bill);
  assert.deepEqual(bill.accepts, [
    { scheme: "exact", network: "hedera:local", amount: "2000000", asset: "0.0.0", payTo: PAYEE, maxTimeoutSeconds: 120, extra: { feePayer: PROCESSOR } },
  ]);
  assert.deepEqual([bill.x402Version, bill.resource.url], [2, "https://api.example/api/seal"]);
  assert.match(first.headers.get("access-control-expose-headers"), /payment-required, payment-response/);
  assert.equal(written.length, 0);

  const payment = await sign(first.bill);
  const bought = await ask(payment);
  assert.deepEqual([bought.status, bought.body.sequence, bought.body.path], [200, 1, []]);
  const { success, transaction } = decode(bought.paid);
  assert.ok(success && processor.settled.get(transaction).payTo === PAYEE);
  assert.deepEqual(processor.asked, ["/verify", "/settle"]);

  const again = await ask(payment);
  assert.deepEqual([again.status, again.paid, again.body.path], [402, null, undefined], "the same payment buys nothing more");
});

test("without a good payment, no work is done and nobody is charged", async () => {
  const { ask, written } = await shop();
  const { bill } = await ask();
  const good = decode(await sign(bill));
  const change = (part) => encode({ ...good, accepted: { ...good.accepted, ...part } });
  const bad = {
    "no payment at all": "!!!",
    "an empty one": encode({}),
    "another receiver": change({ payTo: PAYER }),
    "another network": change({ network: "hedera:testnet" }),
    "half the price": change({ amount: "1000000" }),
    "an amount that is no text": change({ amount: 2000000 }),
    "more than was signed": change({ amount: "2000001" }),
    "another currency": change({ asset: "0.0.5" }),
  };
  for (const [what, payment] of Object.entries(bad)) {
    const r = await ask(payment);
    assert.deepEqual([what, r.status, Boolean(r.bill)], [what, 402, true]);
    // What fits no offer is refused without asking anybody. Only the processor can compare with what was signed.
    assert.deepEqual([what, processor.asked.splice(0)], [what, what === "more than was signed" ? ["/verify"] : []]);
  }
  const other = { net, offer: good.accepted, resource: {} };
  assert.equal((await ask(await signPayment(other, { ...Wallet.createRandom(), address: wallet.address, privateKey: "0x" + "11".repeat(32) }))).status, 402, "signed by somebody else");
  assert.equal(written.length, 0);
  assert.ok(!processor.asked.includes("/settle"));
});

test("a small change of Hedera's exchange rate does not spoil a payment", async () => {
  const { ask } = await shop();
  const { bill } = await ask();
  const { net: where, offer, resource } = await readBill(bill, "hbar", mirrors());
  const pay = (amount) => signPayment({ net: where, offer: { ...offer, amount }, resource }, wallet);
  assert.equal((await ask(await pay("1800000"))).status, 200);
  assert.equal((await ask(await pay("1799999"))).status, 402);
  assert.equal((await ask(await pay("2100000"))).status, 200);
});

test("a seal that fails costs nothing, and a payment that falls through gets nothing", async () => {
  let broken = false;
  const { ask } = await shop(async () => {
    if (broken) throw new Error("no HBAR left");
  });
  const { bill } = await ask();
  broken = true;
  assert.equal((await ask(await sign(bill))).status, 503);
  assert.ok(!processor.asked.includes("/settle"));
  broken = false;

  processor.settle = (answer) => answer({ success: false, errorReason: "insufficient_funds", transaction: "" });
  const refused = await ask(await sign(bill));
  assert.deepEqual([refused.status, refused.body], [402, { error: "the payment did not go through: insufficient_funds" }]);

  processor.settle = (answer) => answer({ success: true, transaction: `${PROCESSOR}@1800000000.5` });
  assert.equal((await ask(await sign(bill))).status, 200);
  const twice = await ask(await sign(bill));
  assert.deepEqual([twice.status, twice.body.error], [402, "this payment was used before"], "even if the processor says it was paid");
  processor.settle = (answer) => answer({ success: true });
  assert.equal((await ask(await sign(bill))).status, 402, "without a transaction there was no payment");

  processor.settle = (_, res) => res.destroy();
  assert.equal((await ask(await sign(bill))).status, 200, "if nobody knows, whoever paid gets what they paid for");
  processor.settle = null;
});

test("it is set up only for an account that can be paid, and a processor that can pay it", async () => {
  const till = (over) => createTill({ net, payTo: PAYEE, price: 0.001, processor: processor.url, ...over });
  await assert.rejects(till({ payTo: "0.0.404" }), /takes an account on local/);
  await assert.rejects(till({ payTo: "0x" + "22".repeat(20) }), /takes an account on local/);
  h.net.state.accounts.set(PAYEE, payee({ receiver_sig_required: true }));
  await assert.rejects(till(), /must sign for everything it receives/);
  h.net.state.accounts.set(PAYEE, payee({ deleted: true }));
  await assert.rejects(till(), /takes an account on local/);
  h.net.state.accounts.set(PAYEE, payee());
  await assert.rejects(till({ processor: undefined }), /say who settles payments on local/);
  await assert.rejects(till({ processor: "http://pay.example" }), /must use https/);
  processor.network = "hedera:elsewhere";
  await assert.rejects(till(), /settles no payments on local/);
  processor.network = "hedera:local";
});

test("a customer never signs more than a cent, and nothing but a simple transfer", async () => {
  const offer = { scheme: "exact", network: "hedera:local", amount: "2000000", asset: "0.0.0", payTo: PAYEE, maxTimeoutSeconds: 120, extra: { feePayer: PROCESSOR } };
  const read = (over, currency = "hbar") => readBill(encode({ x402Version: 2, accepts: [{ ...offer, ...over }] }), currency, mirrors());
  assert.equal((await read({})).price, 0.001);
  assert.equal((await read({ amount: "20000000" })).price, 0.01);
  await assert.rejects(read({ amount: "20002000" }), /asks for \$0\.010001, and this tool pays one cent for a request at most/);
  await assert.rejects(read({ network: "hedera:mainnet", asset: "0.0.456858", amount: "10001" }, "usdc"), /one cent for a request at most/);
  assert.equal((await read({ network: "hedera:mainnet", asset: "0.0.456858", amount: "1000" }, "usdc")).price, 0.001);
  for (const over of [{ network: "eip155:8453" }, { network: "hedera:nowhere" }, { scheme: "upto" }, { asset: "0.0.5" }, { extra: { assetTransferMethod: "transferExecutor" } }])
    await assert.rejects(read(over), /takes no HBAR/);
  await assert.rejects(read({ network: "hedera:mainnet", asset: "0.0.5" }, "usdc"), /takes no USDC/, "another token that calls itself USDC");
  for (const over of [{ payTo: "me" }, { amount: "0" }, { amount: "-5" }, { amount: 5 }, { extra: {} }]) await assert.rejects(read(over), /makes no sense/);
  await assert.rejects(readBill("!!!", "hbar", mirrors()), /takes no HBAR/);
  await assert.rejects(signPayment(await read({ extra: { feePayer: PAYER } }), wallet), /pay the network's fee as well/);
});

test("from the command line: the service sells, and a customer pays only with --pay", async () => {
  const topic = /topic (0\.0\.\d+)/.exec((await h.ok("topic", ...h.sign())).out)[1];
  const cli = fileURLToPath(new URL("../../src/cli.js", import.meta.url));
  const args = ["serve", "--topic", topic, "--port", "0", "--paid-to", PAYEE, "--processor", processor.url, ...h.sign()];
  const server = spawn(process.execPath, [cli, ...args], { cwd: h.dir, env: h.env });
  try {
    let out = "";
    server.stdout.on("data", (d) => (out += d));
    server.stderr.on("data", (d) => (out += d));
    for (let i = 0; i < 600 && !/SERVING/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
    const url = /SERVING on (http:\S+)/.exec(out)?.[1] ?? assert.fail(out);
    assert.match(out, /every text earns \$0\.0010 in HBAR, paid to 0\.0\.2002\. Nobody seals for free/);
    const before = processor.settled.size;
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(list) };
    const { result } = await (await fetch(`${url}/mcp`, init)).json();
    assert.ok(result.tools.length && !result.tools.some((t) => t.name === "seal_text"), "a chat cannot pay, so it gets no seals here");

    writeFileSync(join(h.dir, "answer.txt"), "The answer is 42.\n");
    const seal = ["text", "seal", "answer.txt", "--service", url, "--network", "local"];
    await h.fails(2, /every text costs something here.* To pay, add --pay hbar/, ...seal);
    await h.fails(2, /--pay takes hbar or usdc/, ...seal, "--pay", "gold");
    await h.fails(2, /takes no USDC/, ...seal, "--pay", "usdc", ...h.sign().slice(2));
    assert.equal(processor.settled.size, before);
    const r = await h.ok(...seal, "--pay", "hbar", ...h.sign().slice(2));
    assert.match(r.out, /local: this text costs \$0\.0010, paid in HBAR to 0\.0\.2002/);
    assert.match(r.last, /^SEALED/);
    assert.equal(processor.settled.size, before + 1);
  } finally {
    const ended = new Promise((done) => server.once("exit", done));
    server.kill("SIGTERM");
    await ended;
  }
});
