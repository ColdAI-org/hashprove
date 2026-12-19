// $ANTS through the command line, on a local chain with stand-ins for Hedera's token and exchange rate services.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { AbiCoder, getAddress, getCreateAddress, keccak256, toQuantity } from "ethers";
import { history, network } from "../../src/hedera.js";
import { decodeFile } from "../../src/inscription.js";
import { FULL, SMALL, SMALL_111, harness } from "./harness.js";

const POT = 7149441208791n; // 71,494.41208791 ANTS for a day of the first quarter
const REWARD = POT / 1000n; // what one proof earns on a quiet one
const CUT = REWARD / 10_000n; // and what the project's wallet gets of it
const HBAR = 10n ** 8n;
const account = (n) => ({ account: `0.0.${n}`, evm_address: "0x" + n.toString(16).padStart(40, "0"), deleted: false, receiver_sig_required: false, balance: { balance: 1 } });
const [WALLET, FRIEND] = [account(2002), account(2003)];
// The second account of every local test chain. Its key is public, and worth nothing anywhere else.
const STRANGER = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const start = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10); // tomorrow

let h, hts, mine, record, skip;
before(async () => {
  h = await harness();
  if (!h.chain) return (skip = "Foundry is not installed");
  hts = await h.addTokenService();
  for (const a of [WALLET, FRIEND]) {
    h.net.state.accounts.set(a.account, a);
    await rpc("anvil_setBalance", [a.evm_address, "0x1"]);
  }
  h.addKey("stranger.json", STRANGER);
  // Everybody has the proofs of FlashProve's two examples, so the mine refuses both. There are no other real proofs to
  // test with, so the mine in these tests lets one of the two pass.
  h.changeCode("AntsMine", (code) => {
    assert.equal(code.split(SMALL.commitment).length, 2);
    return code.replace(SMALL.commitment, "e".repeat(64));
  });
  await h.ok("deploy", ...h.sign());
  record = join(h.dir, "deployments", "local.json");
});
afterEach(() => h.reset());
after(() => h?.close());
const it = (name, work) => test(name, (t) => (skip ? t.skip(skip) : work(t)));
const rpc = (...a) => h.chain.rpc(...a);
const nonce = async () => Number((await rpc("eth_getTransactionCount", [h.address, "latest"])).result);
const balance = async (who) => BigInt((await rpc("eth_getBalance", [who, "latest"])).result);
const days = async (n) => (await rpc("evm_increaseTime", [n * 86_400]), await rpc("evm_mine"));
const TERMS = { start, program: [SMALL_111.program, FULL.program], "commission-to": WALLET.account, proposer: "" };
const launch = (change) => {
  const terms = Object.entries({ ...TERMS, proposer: h.address, ...change }).flatMap(([k, v]) => [v ?? []].flat().flatMap((x) => [`--${k}`, x]));
  return ["mine", "launch", ...terms, ...h.sign()];
};
const status = (...more) => h.run("mine", "status", ...more, "--network", "local");
const own = (...args) => ["mine", ...args, ...h.sign()];

it("launching asks for a start, programs, a wallet that can be paid and somebody who proposes", async () => {
  const before = [await nonce(), h.net.state.sent];
  const refused = (says, change) => h.fails(2, says, ...launch(change));
  await h.fails(2, /no AntsMine contract is known on local/, "mine", "status", "--network", "local");
  await refused(/--start takes the first day/, { start: undefined });
  await refused(/--start takes the first day/, { start: "2027-02-31" });
  await refused(/--start can be 90 days from now at most/, { start: "2099-01-01" });
  await refused(/--program takes a program whose proofs count/, { program: undefined });
  await refused(/(ab){32} is not a program that this package knows/, { program: "ab".repeat(32) });
  await refused(/--commission-to takes the account/, { "commission-to": undefined });
  await refused(/local has no account 0\.0\.999/, { "commission-to": "0.0.999" });
  await refused(/not an account: 0xAbC/, { "commission-to": "0xAbC" });
  await refused(/--proposer takes the account .* or nobody/, { proposer: undefined });
  await refused(/local has no account 0\.0\.999/, { proposer: "0.0.999" });
  h.net.state.accounts.set(WALLET.account, { ...WALLET, balance: { balance: 0 } });
  await refused(/0\.0\.\d+ holds no HBAR yet, and a new mine takes no empty account: send it 1 HBAR first/);
  h.net.state.accounts.set(WALLET.account, { ...WALLET, receiver_sig_required: true });
  await refused(/must sign for everything it receives/);
  h.net.state.accounts.set(WALLET.account, WALLET);
  assert.deepEqual([await nonce(), h.net.state.sent], before, "nothing was sent");
});

it("the project launches the mine once, with its picture on Hedera and nothing minted", async () => {
  const before = await balance(h.address);
  const r = await h.ok(...launch());
  assert.equal(r.last, `LAUNCHED: the first day is ${start}`);
  const terms = [
    "The terms, and nobody can change them afterwards:",
    `  the first day is ${start}`,
    `  $0.001 for each proof, and 0.01% of the ANTS that it earns, go to ${WALLET.account}, which is ${getAddress(WALLET.evm_address)}`,
    "  it counts proofs of trustless-ai-1.1.1 (00b7a890fd9e…), with YES",
    "  it counts proofs of trustless-ai-1.1.2 (007d9930dab3…), with YES",
    `  only ${h.address} can propose further versions to $ANTS holders, and drop a broken one`,
  ];
  assert.ok(r.out.startsWith(terms.join("\n") + "\n"), "the terms are shown before anything is sent\n" + r.out);
  const made = JSON.parse(readFileSync(record));
  mine = made.contracts.AntsMine.address;
  const vote = getCreateAddress({ from: mine, nonce: 1 });
  const { contract_id: voteId } = h.net.state.contracts.get(vote.toLowerCase());
  const { token, opensAt, vote: at, voteId: number } = made;
  assert.deepEqual([token, opensAt, at, number], ["0.0.4097", Date.parse(start) / 1000, vote, voteId], "the website takes these from here");
  assert.ok(before - (await balance(h.address)) < 10n ** 18n, "what the token did not cost came back");

  const { out, last } = await h.ok("mine", "status", "--network", "local");
  assert.match(out, /token +ANTS 0\.0\.4097, 0 mined of at most 13,011,983/);
  assert.match(out, /counts +proofs of trustless-ai-1\.1\.1 .*, with YES\ncounts +proofs of trustless-ai-1\.1\.2 .*, with YES\n/);
  assert.match(out, new RegExp(`new ones +if ${h.address} proposes them and \\$ANTS holders accept them`));
  assert.match(out, new RegExp(`commission +0\\.02122241 HBAR for each proof, and 0\\.01% of the ANTS that it earns, to ${getAddress(WALLET.evm_address)}\n`));
  assert.match(out, new RegExp(`opens +${start} 00:00:00 UTC\n`));
  assert.match(last, /^GENUINE/);

  const { picture, description } = made.files;
  for (const uri of [picture, description]) {
    const topic = h.net.state.topics.get(uri.slice("hcs://1/".length));
    assert.ok(topic.admin === null && topic.submit, "nobody can change or delete it");
  }
  Object.assign(process.env, h.env);
  const told = JSON.parse(decodeFile(await history(network("local"), description.slice("hcs://1/".length))).file);
  assert.equal(told.lightLogo, picture);
  assert.match(told.description, /\$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic's stock, \$ANT\./);

  const was = [await nonce(), h.net.state.sent];
  await h.ok(...launch());
  for (const change of [{ "commission-to": FRIEND.account }, { program: SMALL_111.program }, { proposer: "nobody" }]) {
    await h.fails(2, /exists already, with other terms, and nobody can change them/, ...launch(change));
  }
  assert.deepEqual([await nonce(), h.net.state.sent], was, "a second run sends nothing");
});

it("a mine, its votes or its token with any other rule is refused before anything is signed", async () => {
  const before = await nonce();
  const lies = [
    [{ initial_supply: "1" }, /is not the \$ANTS that the mine's code describes/],
    [{ supply_type: "INFINITE", max_supply: "0" }, /is not the \$ANTS/],
    [{ max_supply: "1301198300000001" }, /is not the \$ANTS/],
    [{ treasury_account_id: "0.0.666" }, /is not the \$ANTS/],
    [{ memo: "hcs://1/0.0.666" }, /is not the \$ANTS/],
    [{ custom_fees: { fixed_fees: [{ amount: 1 }], fractional_fees: [] } }, /is not the \$ANTS/],
    [{ custom_fees: { fixed_fees: [], fractional_fees: [{ amount: {} }] } }, /is not the \$ANTS/],
    [{ supply_key: { _type: "ED25519", key: "00" } }, /somebody besides the mine can mint/],
    [{ supply_key: null }, /somebody besides the mine can mint/],
    ...["admin", "fee_schedule", "freeze", "kyc", "metadata", "pause", "wipe"].map((k) => [{ [`${k}_key`]: { _type: "ED25519", key: "00" } }, new RegExp(`has a ${k} key`)]),
  ];
  for (const [lie, says] of lies) {
    h.net.state.lie.token = lie;
    const r = await status();
    assert.equal(r.code, 1, JSON.stringify(lie) + r.out);
    assert.match(r.last, says);
  }
  const claim = own("claim");
  await h.fails(1, /has a wipe key/, ...claim);
  delete h.net.state.lie.token;

  const at = mine.toLowerCase();
  const listed = h.net.state.contracts.get(at);
  h.net.state.contracts.set(at, { ...listed, bytecode: "0x600160005560" + listed.bytecode.slice(2) });
  await h.fails(1, /is not an \$ANTS mine of this package/, ...claim);
  h.net.state.contracts.set(at, { ...listed, admin_key: { _type: "ED25519", key: "00" } });
  await h.fails(1, /has an admin key/, ...claim);
  h.net.state.contracts.set(at, listed);
  const base = JSON.parse(readFileSync(record)).contracts.HashProve.address;
  await h.fails(1, /is not an \$ANTS mine/, ...claim, "--contract", base);

  for (const address of [mine, getCreateAddress({ from: mine, nonce: 1 })]) {
    const { result: code } = await rpc("eth_getCode", [address, "latest"]);
    await rpc("anvil_setCode", [address, code.slice(0, -2) + (code.endsWith("00") ? "01" : "00")]);
    await h.fails(1, /the AntsMine at .* is not the code of this package/, ...claim);
    await rpc("anvil_setCode", [address, code]);
  }
  assert.equal(await nonce(), before, "nothing was signed");
});

it("before the first day, a model can be opened, so nobody else decides whom its proofs pay", async () => {
  const open = (file, ...more) => own("open", file, ...more);
  const before = [await nonce(), await balance(mine)];
  await h.fails(2, /the mine opens 20.*Until then, name whom your model pays with: hashprove mine open/, ...own("proof", SMALL_111.file, "--public"));
  await h.fails(2, /nothing to claim yet$/, ...own("claim"));
  await h.fails(2, /also gives away how long.*Add --public/, ...open(SMALL_111.file));
  await h.fails(1, /no version that the mine counts accepts this proof/, ...open(SMALL.file, "--public"));
  await h.fails(1, /this is a public example of FlashProve's/, ...open(FULL.file, "--public"));
  assert.equal(await nonce(), before[0], "a refusal costs nothing");

  const r = await h.ok(...open(SMALL_111.file, "--public"));
  assert.match(r.out, new RegExp(`^All proofs of this model will pay ${h.address}\\. .* it counts once you mine it\n`));
  assert.match(r.last, new RegExp(`^OPENED in 0x[0-9a-f]{64}: the proofs of this model pay ${h.address}$`));
  assert.equal(await balance(mine), before[1], "opening a model is free of commission");
  await h.fails(2, new RegExp(`this model is open already, and its proofs pay ${h.address}`), ...open(SMALL_111.file, "--public", "--payout", FRIEND.account));
  await days(1);
  assert.match((await status(h.address)).out, /day 0 +0 proofs so far, each earns 71\.49441208 ANTS/);
});

it("a real proof is mined once, for the commission and in public", async () => {
  const proof = (file, ...more) => own("proof", file, ...more);
  const before = await nonce();
  await h.fails(2, /A proof for the mine is public and permanent/, ...proof(SMALL_111.file));
  await h.fails(2, /local has no account 0\.0\.999/, ...proof(SMALL_111.file, "--public", "--payout", "0.0.999"));
  await h.fails(1, /no version that the mine counts accepts this proof/, ...proof(SMALL.file, "--public"));
  const broken = readFileSync(SMALL_111.file);
  broken[64 + 32 + 8] = 3; // the verdict: NO
  writeFileSync(join(h.dir, "broken.bin"), broken);
  await h.fails(1, /no version that the mine counts accepts this proof/, ...proof("broken.bin", "--public"));
  await h.fails(1, /this is a public example of FlashProve's/, ...proof(FULL.file, "--public"));
  assert.equal(await nonce(), before, "a refusal costs nothing");

  const held = await balance(mine);
  const r = await h.ok(...proof(SMALL_111.file, "--public"));
  assert.match(r.out, new RegExp(`^The proofs of this model pay ${h.address}\n`));
  assert.match(r.last, new RegExp(`^MINED in 0x[0-9a-f]{64}: ${h.address} gets a share of today's pot, to claim after midnight UTC`));
  assert.equal((await balance(mine)) - held, 2122241n + 212224n, "a tenth of a cent, and a tenth more in case the rate moves");

  const then = await nonce();
  await h.fails(1, /this proof was mined before, and each one counts once/, ...proof(SMALL_111.file, "--public"));
  await h.fails(2, new RegExp(`the proofs of this model pay ${h.address}$`), ...proof(SMALL_111.file, "--public", "--payout", FRIEND.account));
  assert.equal(await nonce(), then);

  const { out } = await status(h.address);
  assert.match(out, /day 0 +1 proofs so far/);
  assert.match(out, /you +0 ANTS to claim, and 1 proofs today/);
  await h.fails(2, /nothing to claim yet: the proofs of today count after midnight UTC/, ...own("claim"));
});

it("the reward can be claimed the next day, and the token is allowed on the way", async () => {
  await days(1);
  assert.match((await status(h.address)).out, /you +71\.48726264 ANTS to claim, and 0 proofs today/);
  const { last } = await h.ok(...own("claim"));
  assert.equal(last, `CLAIMED 71.48726264 ANTS for ${h.address}`);
  assert.equal(await hts.balanceOf(h.address), REWARD - CUT);
  const { out } = await status();
  assert.match(out, /71\.48726264 mined of at most 13,011,983/);
  assert.match(out, /\n +0\.00714944 ANTS wait for hashprove mine collect\n/);
  await h.fails(2, /nothing to claim yet$/, ...own("claim"));
});

it("claiming for somebody who does not allow the token says what is missing, and loses nothing", async () => {
  // One more share for the friend: yesterday's proof, as if it had paid them.
  const key = keccak256(AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [FRIEND.evm_address, 2]));
  await rpc("anvil_setStorageAt", [mine, key, "0x" + (1n << 32n).toString(16).padStart(64, "0")]);
  const ready = /you +71\.48726264 ANTS to claim/;
  assert.match((await status(FRIEND.account)).out, ready);
  await h.fails(2, /must allow the token 0\.0\.4097 first/, ...own("claim", "--payout", FRIEND.account));
  assert.match((await status(FRIEND.account)).out, ready);
});

it("the commissions go to the project's wallet when somebody asks for it, all but 5 HBAR", async () => {
  const wallet = getAddress(WALLET.evm_address);
  const before = await nonce();
  const missing = `${wallet} must allow the token 0.0.4097 first. Until then, its 0.00714944 ANTS wait in the mine`;
  await h.fails(2, new RegExp(missing), ...own("collect"));
  assert.equal(await nonce(), before, "a refusal costs nothing");
  await rpc("anvil_setBalance", [mine, toQuantity(7n * HBAR)]);
  assert.match((await status()).out, /\n +2\.0 HBAR and 0\.00714944 ANTS wait for hashprove mine collect\n/);
  const held = await balance(wallet);
  const { stdout } = await h.ok(...own("collect"));
  assert.ok(stdout.endsWith(`COLLECTED 2.0 HBAR for ${wallet}\n${missing}\n`), stdout);
  assert.equal((await balance(wallet)) - held, 2n * HBAR);
  assert.equal(await balance(mine), 5n * HBAR);

  await hts.associate(wallet);
  assert.equal((await h.ok(...own("collect"))).last, `COLLECTED 0.00714944 ANTS for ${wallet}`);
  assert.equal(await hts.balanceOf(wallet), CUT);
  await h.fails(2, /nothing to collect yet: the first 5 HBAR of the commissions stay in the mine/, ...own("collect"));
});

it("a new version counts when the project proposes it and the holders accept it, a quarter later", async () => {
  const about = "https://example.org/audit";
  const propose = (...more) => own("propose", SMALL.program, "--about", about, ...more);
  await h.fails(2, /no vote is running/, ...own("vote", "yes", "1"));
  await h.fails(2, /--about takes the address of a page/, ...own("propose", SMALL.program));
  await h.fails(2, /--accept takes yes, within-limits or both/, ...propose("--accept", "no"));
  await h.fails(2, /trustless-ai-1\.1\.1 \(.*\) is on the list already/, ...own("propose", SMALL_111.program, "--about", about));
  await h.fails(2, new RegExp(`only ${h.address} can do this`), "mine", "propose", SMALL.program, "--about", about, ...h.sign("stranger.json"));
  assert.match((await h.ok(...propose())).last, /^PROPOSED: vote 0 takes yes until 20\S+ \S+ UTC, no until 20\S+ \S+ UTC$/);
  await h.fails(2, /the last vote is not closed yet/, ...propose());

  for (const bad of [["maybe", "1"], ["yes"], ["yes", "1e3"], ["no", "1.123456789"]]) await h.fails(2, /say yes or no, and how many ANTS/, ...own("vote", ...bad));
  await h.fails(2, /has 71\.48726264 ANTS to vote with/, ...own("vote", "yes", "72"));
  await h.fails(2, /has 0 ANTS to vote with/, "mine", "vote", "no", "all", ...h.sign("stranger.json"));
  const voted = await h.ok(...own("vote", "no", "1.5"));
  assert.match(voted.out, new RegExp(`About it: ${about}`));
  await h.ok(...own("vote", "yes", "all"));
  assert.equal(await hts.balanceOf(h.address), 0n);
  const { out } = await status(h.address);
  assert.match(out, /vote +count proofs of trustless-ai-1\.1\.0 \(00c708552845…\), with YES\?\n +yes until 20.*, no until 20.*\n +69\.98726264 ANTS say yes, 1\.5 say no\. About it: https:\/\/example\.org\/audit/);
  assert.match(out, /71\.48726264 ANTS locked in votes/);
  await h.fails(2, /the vote runs until/, ...own("close"));
  await h.fails(2, /nothing to unlock before 20/, ...own("unlock"));

  await days(12);
  await h.fails(2, /in the last two days of a vote, only no counts/, ...own("vote", "yes", "1"));
  await days(2);
  await h.fails(2, /no vote is running/, ...own("vote", "no", "1"));
  assert.match((await status()).out, /\n +over, waits for hashprove mine close/);
  const closed = await h.ok("mine", "close", ...h.sign("stranger.json"));
  assert.match(closed.out, /ACCEPTED: 69\.98726264 ANTS said yes, 1\.5 said no/);
  assert.match(closed.last, /^Proofs of trustless-ai-1\.1\.0 .* count from 20/);
  await h.fails(2, /no vote waits to be counted/, ...own("close"));
  assert.equal((await h.ok("mine", "unlock", h.address, ...h.sign("stranger.json"))).last, `UNLOCKED 71.48726264 ANTS for ${h.address}`);
  assert.equal(await hts.balanceOf(h.address), REWARD - CUT);

  await h.fails(2, /proofs of trustless-ai-1\.1\.0 .* count from 20/, ...own("proof", SMALL.file, "--public"));
  await days(77);
  // Another program's proof of the same FlashProve proof: the version counts now, and the proof has counted already.
  await h.fails(1, /this proof was mined before/, ...own("proof", SMALL.file, "--public"));
  const s = JSON.parse((await h.run("mine", "status", "--network", "local", "--json")).last);
  assert.equal(s.result, "passed");
  assert.deepEqual(s.versions.map((v) => [v.program.slice(0, 4), v.verdicts, v.from <= s.now]), [["00b7", 2, true], ["007d", 2, true], ["00c7", 2, true]]);
  assert.equal(s.votes[0].passed, true);
});

it("the project can drop a broken version at once, but never the last one", async () => {
  await h.fails(2, new RegExp(`only ${h.address} can do this`), "mine", "drop", SMALL.program, ...h.sign("stranger.json"));
  for (const { program } of [SMALL_111, FULL]) await h.ok(...own("drop", program));
  await h.fails(2, /trustless-ai-1\.1\.2 \(.*\) is not on the list/, ...own("drop", FULL.program));
  await h.fails(2, /this is the last version that counts/, ...own("drop", SMALL.program));
  await h.fails(1, /no version that the mine counts accepts this proof/, ...own("proof", SMALL_111.file, "--public"));
});

it("a launch that broke off goes on where it stopped, here for a mine whose list nobody can change", async () => {
  const made = JSON.parse(readFileSync(record, "utf8"));
  delete made.contracts.AntsMine;
  delete made.files.description;
  writeFileSync(record, JSON.stringify(made));
  const sent = h.net.state.sent;
  h.net.state.refuse = "topic";
  await h.fails(2, /STOPPED/, ...launch({ proposer: "nobody" }));
  assert.equal(JSON.parse(readFileSync(record)).files.picture, made.files.picture, "the picture is not written again");
  h.net.state.refuse = null;
  const { out } = await h.ok(...launch({ proposer: "nobody" }));
  assert.match(out, /nobody can ever change that list/);
  const again = JSON.parse(readFileSync(record));
  assert.equal(again.files.picture, made.files.picture);
  assert.notEqual(again.contracts.AntsMine.address, mine);
  assert.ok(h.net.state.sent - sent <= 3, "one file only");
  assert.match((await status()).out, /new ones +never/);
  const { out: first } = await h.ok(...own("proof", SMALL_111.file, "--public", "--payout", WALLET.account));
  assert.ok(first.startsWith(`The proofs of this model will pay ${getAddress(WALLET.evm_address)}\n`), first);
  for (const change of [["propose", SMALL.program, "--about", "x"], ["drop", FULL.program]]) {
    await h.fails(2, /launched without anybody who could change its list/, ...own(...change));
  }
});
