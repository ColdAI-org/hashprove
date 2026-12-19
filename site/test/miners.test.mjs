// The page of the miners: what it reads from the contracts, and a vote, from the button to the $ANTS that come back. The contracts run
// on a local chain, behind a stand-in for Hedera. A wallet's part is Hedera's own SDK. Nothing here leaves this computer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { AccountAllowanceApproveTransaction, AccountId, Client, ContractExecuteTransaction, Hbar, PrivateKey, Timestamp, Transaction, TransactionId } from "@hiero-ledger/sdk";
import { Interface, ZeroHash, getCreateAddress, keccak256 } from "ethers";
import { programKey } from "../../src/check.js";
import { DEV_KEY, FULL, SMALL, SMALL_111, harness, openEvm } from "../../test/js/harness.js";
import { NotEnough } from "../client/approval.js";
import { openMirror } from "../client/ledger.js";
import { DAY, encode, openMine, versionsIn, votesIn, whyNot } from "../client/mine.js";
import { VALID, allow, callContract } from "../client/transaction.js";
import { castVote, resume, takeBack, unitsIn } from "../client/voting.js";

const abi = (name) => new Interface(JSON.parse(readFileSync(fileURLToPath(new URL(`../../artifacts/${name}.json`, import.meta.url)), "utf8")).abi);
const [MINE, VOTE] = [abi("AntsMine"), abi("AntsVote")];
const ME = "0.0.1001";
const WALLET = "0.0.2002"; // gets the commissions
const REWARD = 7149441208n; // 71.49441208 $ANTS, for one proof on a day of the first quarter
const PAID = 7148726264n; // and what its miner gets: 0.01% less
const key = PrivateKey.fromStringECDSA(DEV_KEY);
const start = new Date(Date.now() + DAY * 1000).toISOString().slice(0, 10); // tomorrow

// ------------------------------------------------------------------------------------------------ bytes, next to the libraries

test("calls and answers are those of a library that everybody uses", () => {
  const me = `0x${"9f".repeat(20)}`;
  for (const [name, ...args] of [["proofsOn", 7], ["reward", 91], ["pot", 0], ["earned", me]]) assert.equal(encode(name, ...args), MINE.encodeFunctionData(name, args), name);
  const most = 2n ** 64n - 1n;
  for (const [name, ...args] of [["versions"], ["votes"], ["locked", 3, me], ["vote", 2, true, most], ["vote", 0, false, 1], ["unlock", 1, me]]) {
    assert.equal(encode(name, ...args), VOTE.encodeFunctionData(name, args), name);
  }

  const programs = ["a", "b", "c"].map((x) => keccak256(Buffer.from(x)));
  const versions = programs.map((program, i) => [program, 2 * i + 2, 1_800_000_000 + i]);
  const shown = (v) => versionsIn(VOTE.encodeFunctionResult("versions", [v]));
  assert.deepEqual(shown(versions), versions.map(([program, verdicts, from]) => ({ program: program.slice(2), verdicts, from })));
  assert.deepEqual(shown([]), []);

  const texts = ["", "https://example.org/audit", "x".repeat(32), "ä漢🐜".repeat(40)];
  const votes = texts.map((about, i) => [programs[i % 3], 2, 1_900_000_000 + i, i > 1, i === 2, most, BigInt(i), about]);
  const read = votesIn(VOTE.encodeFunctionResult("votes", [votes]));
  assert.deepEqual(read, votes.map(([program, verdicts, endsAt, closed, passed, yes, no, about], id) => ({ id, program: program.slice(2), verdicts, endsAt, yesUntil: endsAt - 2 * DAY, closed, passed, yes, no, about })));
  assert.deepEqual(votesIn(VOTE.encodeFunctionResult("votes", [[]])), []);
});

test("the page has words for every reason why a vote or a way back can fail", () => {
  for (const name of ["TooLateForYes", "VoteIsOver", "VoteIsRunning", "NothingLocked", "TokenRefused"]) assert.match(whyNot(VOTE.getError(name).selector), /^[A-Z].*\.$/, name);
  assert.equal(whyNot("0x"), undefined);
  assert.equal(whyNot(ZeroHash), undefined);
});

test("both transactions are byte for byte those of Hedera's own SDK", () => {
  const o = { payer: "0.0.7654321", start: [1_797_700_000, 7], nodes: ["0.0.3", "0.0.38"], most: 205_555_556 };
  const same = (mine, transaction) => {
    const theirs = transaction
      .setTransactionId(new TransactionId(AccountId.fromString(o.payer), new Timestamp(...o.start)))
      .setNodeAccountIds(o.nodes.map((n) => AccountId.fromString(n)))
      .setMaxTransactionFee(Hbar.fromTinybars(o.most))
      .setTransactionValidDuration(VALID)
      .freeze()
      .toBytes();
    assert.equal(Buffer.from(mine).toString("hex"), Buffer.from(theirs).toString("hex"));
  };
  for (const amount of [1n, 127n, 128n, REWARD, 1301198300000000n]) {
    same(allow(o, { token: "0.0.4097", spender: "0.0.90000004", amount }), new AccountAllowanceApproveTransaction().approveTokenAllowance("0.0.4097", o.payer, "0.0.90000004", amount));
  }
  const data = encode("vote", 1, true, REWARD);
  same(callContract(o, { contract: "0.0.90000004", gas: 250_000, data }), new ContractExecuteTransaction().setContractId("0.0.90000004").setGas(250_000).setFunctionParameters(Buffer.from(data.slice(2), "hex")));
});

test("an amount is what a person types", () => {
  const good = { 1: 100_000_000n, "71.49441208": REWARD, " 71,494.5 ": 7149450000000n, "0.00000001": 1n, 13011983: 1301198300000000n, 0: 0n };
  for (const [text, units] of Object.entries(good)) assert.equal(unitsIn(text), units, text);
  for (const text of ["", "all", "-1", "1e3", "1.123456789", ".5", "1 000", "0x10", "١"]) assert.equal(unitsIn(text), undefined, text);
});

// ------------------------------------------------------------------------------------------------ with the real contracts

let h, hts, skip, mine, setup, client, wallet, notes, told;
const honest = globalThis.fetch;
const mirror = openMirror("testnet");
before(async () => {
  h = await harness();
  if (!h.chain) return (skip = "Foundry is not installed");
  hts = await h.addTokenService();
  const wallets = { account: WALLET, evm_address: `0x${"2002".padStart(40, "0")}`, deleted: false, receiver_sig_required: false, balance: { balance: 1 } };
  h.net.state.accounts.set(WALLET, wallets);
  await h.chain.rpc("anvil_setBalance", [wallets.evm_address, "0x1"]);
  // Everybody has the proofs of FlashProve's two examples, so the mine refuses both. Here, one of the two counts.
  h.changeCode("AntsMine", (code) => code.replace(SMALL.commitment, "e".repeat(64)));
  await h.ok("deploy", ...h.sign());
  await h.ok("mine", "launch", "--start", start, "--program", SMALL_111.program, "--program", FULL.program, "--commission-to", WALLET, "--proposer", h.address, ...h.sign());

  const made = JSON.parse(readFileSync(join(h.dir, "deployments", "local.json"), "utf8"));
  setup = { mine: made.contracts.AntsMine.address, vote: made.vote, voteId: made.voteId, token: made.token, opensAt: made.opensAt };
  assert.equal(setup.vote, getCreateAddress({ from: setup.mine, nonce: 1 }));
  openEvm(h, { id: made.token, address: hts.token }, { [ME]: h.address, [made.token]: hts.token, [made.voteId]: made.vote });
  mine = openMine(mirror, setup);
  client = Client.forNetwork({ [h.net.node]: "0.0.3" });
  globalThis.fetch = (url, options) => {
    const path = String(url).replace(/^https:\/\/testnet\.mirrornode\.hedera\.com(?=\/)/, "");
    return honest(path.startsWith("/") ? `${h.net.mirror}${path}` : url, options);
  };
});
after(() => (client?.close(), h?.close()));
beforeEach(() => {
  [notes, told] = [[], []];
  /** Signs what it gets, and hands it in. */
  wallet = {
    asked: [],
    async ask(account, bytes, sent) {
      sent({ request: 1, topic: "x" });
      const transaction = Transaction.fromBytes(bytes);
      wallet.asked.push(transaction);
      return (await (await transaction.sign(key)).execute(client)).toJSON();
    },
  };
  if (h.net.state.tinybars) Object.assign(h.net.state, { tinybars: 100_00000000, transactions: [] });
});
const it = (name, work) => test(name, (t) => (skip ? t.skip(skip) : work(t)));
const later = async (days) => (await h.chain.rpc("evm_increaseTime", [days * DAY]), await h.chain.rpc("evm_mine"));
const own = (...args) => h.ok("mine", ...args, ...h.sign());
const page = () => ({
  network: "testnet", mirror, mine, token: setup.token, contract: { address: setup.vote, id: setup.voteId }, wallet, account: ME,
  note: (what) => notes.push(what), tell: (kind, request) => told.push(request ? `${kind}, shown` : kind), every: 0.02,
});
const said = async () => JSON.parse((await h.ok("mine", "status", ME, "--json", "--network", "local")).stdout);

it("a public server that stalls now and then does not show", async () => {
  const usual = globalThis.fetch;
  const stalls = (times) =>
    (globalThis.fetch = (url, options) => {
      if (!String(url).endsWith("/contracts/call") || times-- <= 0) return usual(url, options);
      const stalled = { _status: { messages: [{ message: "FAIL_INVALID", detail: "", data: "" }] } }; // as Hedera's says it
      return Promise.resolve(Response.json(stalled, { status: 500 }));
    });
  try {
    stalls(2);
    assert.equal((await mine.state()).pot, 7149441208791n);
    stalls(Infinity);
    await assert.rejects(mine.state(), { message: "Hedera’s public server did not answer (500). Try again in a minute.", unclear: true });
  } finally {
    globalThis.fetch = usual;
  }
});

it("before the first day, the page shows what that day will give", async () => {
  const s = await mine.state();
  assert.deepEqual([s.day, s.minted, s.proofs, s.pot, s.reward], [-1, 0n, 0, 7149441208791n, REWARD]);
  assert.deepEqual(s.versions.map((v) => v.program), [SMALL_111.program, FULL.program].map((name) => programKey(name).replace(/^0x/, "")));
  assert.deepEqual(s.votes, []);
  assert.deepEqual(await mine.accountOf(ME), { id: ME, address: h.address.toLowerCase(), holds: 0n, ready: 0n, shares: 0, locked: [] });
  await assert.rejects(mine.accountOf("0.0.4711"), /4711/);
});

it("its numbers are those of the command line", async () => {
  await later(1);
  await own("open", SMALL_111.file, "--public");
  await own("proof", SMALL_111.file, "--public");
  const [s, cli, me] = [await mine.state(), await said(), await mine.accountOf(ME)];
  assert.deepEqual([s.day, s.proofs, s.pot, s.reward, me.shares, me.ready], [0, 1, 7149441208791n, REWARD, 1, 0n]);
  assert.deepEqual([cli.day, cli.proofs, cli.pot, cli.reward, cli.shares, cli.ready], [0, 1, "7149441208791", String(REWARD), 1, "0"]);

  await later(1);
  assert.deepEqual([(await mine.accountOf(ME)).ready, await mine.proofsOn([0, 1])], [PAID, [1, 0]]);
  await own("claim");
  const { minted, day } = await mine.state();
  const { holds, ready } = await mine.accountOf(ME);
  assert.deepEqual([day, minted, holds, ready], [1, PAID, PAID, 0n]);
});

it("a holder votes with a part of their $ANTS, and then with the rest", async () => {
  const about = "https://example.org/audit";
  await own("propose", SMALL.program, "--about", about);
  const before = await mine.state();
  assert.deepEqual(before.votes.map((v) => [v.about, v.yes, v.no, v.closed, v.verdicts]), [[about, 0n, 0n, false, 2]]);

  let known;
  await castVote({ ...page(), ballot: { vote: 0, yes: false, units: unitsIn("1.5") }, said: (b) => (known = b) });
  assert.deepEqual(known, { vote: 0, yes: false, units: 150_000_000n });
  assert.deepEqual(told, ["allow", "allow, shown", "vote", "vote, shown"]);
  assert.deepEqual(wallet.asked.map((t) => t instanceof ContractExecuteTransaction), [false, true]);
  const [{ tokenId, spenderAccountId, amount }] = wallet.asked[0].tokenApprovals; // only the other kind has them
  assert.deepEqual([String(tokenId), String(spenderAccountId), BigInt(String(amount))], [setup.token, setup.voteId, 150_000_000n], "it asks for no more than these $ANTS");
  assert.equal(String(wallet.asked[1].contractId), setup.voteId);
  assert.ok(wallet.asked.every((t) => Number(t.maxTransactionFee.toTinybars()) <= 0.25 * 20e8), "neither can cost more than 25 cents");
  assert.deepEqual(notes.map((n) => [n.kind, n.vote, n.yes, n.units]), [["allow", 0, false, "150000000"], ["vote", 0, false, "150000000"]], "the browser can go on from here");

  await castVote({ ...page(), ballot: { vote: 0, yes: true, units: null }, said: (b) => (known = b) });
  assert.equal(known.units, PAID - 150_000_000n);
  const [{ yes, no }] = (await mine.state()).votes;
  const me = await mine.accountOf(ME, [0]);
  assert.deepEqual([yes, no, me.holds, me.locked], [PAID - 150_000_000n, 150_000_000n, 0n, [PAID]]);
  assert.deepEqual((await said()).votes.map((v) => [v.yes, v.no, v.locked]), [[String(yes), String(no), String(PAID)]]);
});

it("somebody without $ANTS, or without HBAR, hears so before the wallet opens", async () => {
  await assert.rejects(castVote({ ...page(), ballot: { vote: 0, yes: true, units: null } }), /has no \$ANTS, and one \$ANTS is one vote/);
  await assert.rejects(takeBack({ ...page(), ended: [] }), /has no \$ANTS in a vote that is over/);
  h.net.state.tinybars = 1_000_000;
  const rich = { ...mine, accountOf: async () => ({ address: h.address, holds: PAID }) };
  await assert.rejects(castVote({ ...page(), mine: rich, ballot: { vote: 0, yes: true, units: PAID + 1n } }), /has fewer \$ANTS than that/);
  await assert.rejects(castVote({ ...page(), mine: rich, ballot: { vote: 0, yes: true, units: 1n } }), NotEnough);
  h.net.state.tinybars = 100_00000000;
  assert.deepEqual([wallet.asked.length, notes.length], [0, 0]);
});

it("the contract's own reason is shown, and nothing is signed for it", async () => {
  const rich = { ...mine, accountOf: async () => ({ address: h.address, holds: PAID, locked: [PAID] }) };
  await assert.rejects(takeBack({ ...page(), mine: rich, ended: [0] }), { message: "This vote is still running." });
  await later(12.5);
  const allowed = { ...mirror, allows: async () => PAID };
  await assert.rejects(castVote({ ...page(), mirror: allowed, mine: rich, ballot: { vote: 0, yes: true, units: 1n } }), { message: "In the last two days of a vote, only no counts." });
  assert.equal(wallet.asked.length, 0);
});

it("after the vote, the $ANTS come back, whoever won", async () => {
  await later(2);
  const { votes, now } = await mine.state();
  assert.ok(votes[0].endsAt <= now && !votes[0].closed);
  assert.equal(await takeBack({ ...page(), ended: [0] }), PAID);
  assert.deepEqual(told, ["unlock", "unlock, shown"]);
  const me = await mine.accountOf(ME, [0]);
  assert.deepEqual([me.holds, me.locked], [PAID, [0n]]);

  await own("close");
  const after = await mine.state();
  assert.deepEqual([after.votes[0].closed, after.votes[0].passed], [true, true]);
  assert.equal(after.versions.length, 3);
  assert.ok(after.versions[2].from > after.now, "holders have a quarter to look at it before it counts");
});

it("what is declined changes nothing, and a page that comes back finds what was approved", async () => {
  await own("propose", "hashprove-flashprove2-0.1.0", "--accept", "both", "--about", "https://example.org/2");
  const ask = wallet.ask;
  wallet.ask = async () => Promise.reject(new Error("User rejected."));
  await assert.rejects(castVote({ ...page(), ballot: { vote: 1, yes: true, units: 5n } }), { message: "You declined it in HashPack." });
  assert.equal((await mine.state()).votes[1].yes, 0n);

  // The phone throws the page away after both approvals. The new page has only what the browser kept.
  wallet.ask = ask;
  notes = [];
  await castVote({ ...page(), ballot: { vote: 1, yes: true, units: 5n } });
  const pending = notes.map((n) => JSON.parse(JSON.stringify(n)));
  assert.deepEqual(await Promise.all(pending.map((p) => resume({ mirror, pending: p, every: 0.02 }))), [true, false], "after the first there is a vote to cast, and after the second there is not");
  assert.equal((await mine.state()).votes[1].yes, 5n);
});

it("a transaction that the chain refuses is no vote", async () => {
  const blind = { ...mirror, allows: async () => PAID, call: async () => "0x" }; // says that all is well
  await assert.rejects(castVote({ ...page(), mirror: blind, ballot: { vote: 7, yes: true, units: 5n } }), /Hedera did not take it: CONTRACT_REVERT_EXECUTED/);
});

it("the page says so when Hedera's public server does not answer", async () => {
  h.net.state.lie.status = 503;
  await assert.rejects(mine.state(), /Hedera/);
  h.net.state.lie = {};
  await assert.rejects(openMine(mirror, { ...setup, vote: `0x${"77".repeat(20)}` }).state(), /does not find the contract/);
});
