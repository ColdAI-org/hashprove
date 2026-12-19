// $ANTS from the command line: mine proofs, claim what they earned, vote on new versions, and launch the mine.
import { readFileSync } from "node:fs";
import { Contract, ZeroAddress, formatUnits, parseUnits } from "ethers";
import { ants, antsMine, antsVote, mineState, payable, tokenDescription, verifyMine } from "./ants.js";
import { parseBundle } from "./bundle.js";
import { PROGRAMS, programKey, programName } from "./check.js";
import { STATUS, deploy, deployments, gas, openChain, transact, verifyDeployment } from "./contracts.js";
import { listed, network, read } from "./hedera.js";
import { openLedger } from "./ledger.js";
import { VERDICTS, addressOf, inscribe, link, onChain, program, publicOn, record, row, say, signing, verdictsFor } from "./terminal.js";
import { isEntityId, readFile, reject, stop, when } from "./util.js";
import { proofHolds } from "./verify.js";

const DAY = 86_400;
const TOKEN = [
  "function associate() returns (uint256)", // an account has to allow a token first (HIP-719)
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
];
const verdicts = (mask) => ({ 2: "YES", 4: "WITHIN LIMITS", 6: "YES or WITHIN LIMITS" })[mask];
const version = (v) => `${program(v.program)}, with ${verdicts(v.verdicts)}`;
const hbar = (tinybars) => `${formatUnits(tinybars, 8)} HBAR`;
const date = (seconds) => when(String(seconds));
const plain = (value) => JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v)));

/** Why a contract refuses a call, in words. The network finds that out before anything is paid. */
const WHY = {
  NotOpen: () => "the mine is not open yet",
  NothingLeft: () => "the mine has nothing left to give",
  NotAVersion: () => "the program behind this proof does not count: see hashprove mine status",
  PublicExample: () => "this is a public example of FlashProve's. Everybody has its proof, so it cannot mine",
  PaysAnother: (payout) => `the proofs of this model pay ${payout}`,
  BadPayout: () => "Hedera does not know the payout address",
  ProofRefused: (status) => `the contract refuses this proof: ${STATUS[Number(status)]}`,
  AlreadyMined: () => "this proof was mined before, and each one counts once",
  TooLateForYes: () => "in the last two days of a vote, only no counts",
};
const deadlines = (v) => `yes until ${date(v.yesUntil)}, no until ${date(v.endsAt)}`;
const ABOUT_THE_PROOF = ["PublicExample", "ProofRefused", "AlreadyMined"];

async function send(chain, contract, method, args, tinybars) {
  try {
    return await transact(chain, contract, method, args, tinybars);
  } catch (e) {
    const { name, args: details = [] } = e.refusal ?? {};
    if (!WHY[name]) throw e;
    return (ABOUT_THE_PROOF.includes(name) ? reject : stop)(WHY[name](...details));
  }
}

/** Proves that the mine is genuine, looks around, and lets `work` ask for a price before the first signature. */
const onMine = (o, work) =>
  onChain(o, null, async (chain, net, agree) => {
    const at = await verifyMine(chain, addressOf(net, "AntsMine", o.contract));
    const price = (about, most, [plus, mostPlus] = [0, 0]) =>
      agree(() => {
        const [a, m] = gas(about, most)(chain);
        return [a + plus, m + mostPlus];
      });
    return work({ chain, net, at, me: chain.signer.address, mine: antsMine(chain, at.mine), vote: antsVote(chain, at.vote), price });
  });

async function mineStatus([who], o) {
  const net = network(o.network ?? "mainnet", o.mirror);
  const chain = await openChain(net);
  try {
    const at = await verifyMine(chain, addressOf(net, "AntsMine", o.contract));
    const s = await mineState(chain, at, who && (await payable(net, who)));
    row("mine", at.mine);
    row("votes", at.vote);
    row("token", `ANTS ${at.token}, ${ants(at.minted)} mined of at most 13,011,983`);
    for (const v of s.versions) row("counts", `proofs of ${version(v)}${v.from > s.now ? `, from ${date(v.from)}` : ""}`);
    row("new ones", at.proposer === ZeroAddress ? "never" : `if ${at.proposer} proposes them and $ANTS holders accept them`);
    row("commission", `${hbar(s.commission)} for each proof, and 0.01% of the ANTS that it earns, to ${at.wallet}`);
    const waiting = [s.waiting && hbar(s.waiting), s.cut && `${ants(s.cut)} ANTS`].filter(Boolean);
    row("", waiting.length && `${waiting.join(" and ")} wait for hashprove mine collect`);
    row("opens", !s.open && date(at.opensAt));
    if (s.open) row(`day ${s.day}`, `${s.proofs} proofs so far, each earns ${ants(s.reward)} ANTS. It ends ${date(s.ends)}`);
    for (const v of s.votes.filter((v) => !v.closed)) {
      row("vote", `count proofs of ${version(v)}?`);
      row("", s.now < v.endsAt ? deadlines(v) : "over, waits for hashprove mine close");
      row("", `${ants(v.yes)} ANTS say yes, ${ants(v.no)} say no. About it: ${v.about}`);
    }
    if (who) {
      const locked = s.votes.reduce((sum, v) => sum + v.locked, 0n);
      row("you", s.open && `${ants(s.ready)} ANTS to claim, and ${s.shares} proofs today`);
      row(s.open ? "" : "you", locked && `${ants(locked)} ANTS locked in votes`);
    }
    say("GENUINE: the mine is this package's code, nobody can change or delete it, and nobody else can make ANTS");
    return plain({ ...at, ...s });
  } finally {
    chain.close();
  }
}

/** The version of the list that has accepted this proof. A bundle doesn't say, but only one program can have made it. */
async function versionOf(bundle, { versions, now }) {
  if (bundle.callStatus || bundle.resultStatus) reject("this proof says that its check failed, so it earns nothing");
  for (const v of versions) {
    if (!(await proofHolds(v.program, bundle))) continue;
    if (now < v.from) stop(`proofs of ${version(v)} count from ${date(v.from)}`);
    const mask = { YES: 2, "WITHIN LIMITS": 4 }[bundle.verdict];
    if (!(v.verdicts & mask)) reject(`the mine counts proofs of ${version(v)}, and this one says ${bundle.verdict}`);
    return v;
  }
  return reject("no version that the mine counts accepts this proof: see hashprove mine status");
}

/** What `mine open` and `mine proof` share: a proof that counts, and whom the proofs of its model pay. */
const withProof = (file, o, work) => {
  publicOn(o, "A proof for the mine");
  const b = parseBundle(readFile(file ?? stop("which bundle?"), "proof bundle"));
  const [commitment, input, output] = [b.commitment, b.input, b.output].map((hex) => "0x" + hex);
  return onMine(o, async (mining) => {
    const { chain, net, at, me, mine } = mining;
    const s = await mineState(chain, at);
    const of = async () => "0x" + (await versionOf(b, s)).program;
    const before = await mine.payoutOf(commitment);
    const first = before === ZeroAddress;
    const payout = first || o.payout ? await payable(net, o.payout ?? me) : before;
    const args = async () => [commitment, await of(), input, output, b.abi, payout];
    return work({ ...mining, s, first, before, payout, args });
  });
};

/** Comes before everything else that shows a proof of the model, and may come before the mine's first day. */
const mineOpen = ([file], o) =>
  withProof(file, o, async ({ chain, mine, price, first, before, payout, args }) => {
    if (!first) stop(`this model is open already, and its proofs pay ${before}`);
    const call = await args();
    say(`All proofs of this model will pay ${payout}. This one only shows that you can prove the model: it counts once you mine it`);
    await price(530_000, 2_000_000);
    const { hash } = await send(chain, mine, "open", call);
    say(`OPENED in ${hash}: the proofs of this model pay ${payout}`);
    return { transaction: hash, payout };
  });

const mineProof = ([file], o) =>
  withProof(file, o, async ({ chain, at, mine, price, s, first, before, payout, args }) => {
    if (!s.open) stop(`the mine opens ${date(at.opensAt)}. Until then, name whom your model pays with: hashprove mine open`);
    if (s.pot < 1000n) stop(WHY.NothingLeft());
    const call = await args();
    say(`The proofs of this model ${first ? "will " : ""}pay ${first ? payout : before}`);
    await price(first ? 600_000 : 375_000, 2_000_000, [0.001, 0.0011]);
    const due = s.commission + s.commission / 10n; // the rate may move on the way
    const { hash } = await send(chain, mine, "mine", call, due);
    say(`MINED in ${hash}: ${payout} gets a share of today's pot, to claim after midnight UTC`);
    return { transaction: hash, payout };
  });

/** Whether a claim failed because the account does not allow the token. Then nothing was paid, and nothing is lost. */
const notAllowed = (e) => e.refusal?.name === "TokenService" && Number(e.refusal.args[0]) === 184;

const mineClaim = (_, o) =>
  onMine(o, async ({ chain, net, at, me, mine, price }) => {
    const payout = await payable(net, o.payout ?? me);
    const { open, ready, shares } = await mineState(chain, at, payout);
    if (!open || !ready) stop(`nothing to claim yet${shares ? ": the proofs of today count after midnight UTC" : ""}`);
    await price(200_000, 1_500_000);
    const claim = () => send(chain, mine, "claim", [payout]);
    const { events } = await claim().catch(async (e) => {
      if (!notAllowed(e)) throw e;
      if (payout !== me) stop(`${payout} must allow the token ${at.token} first: claim with its own key, or associate it in its wallet`);
      await send(chain, new Contract(at.tokenAddress, TOKEN, chain.signer), "associate", []);
      return claim();
    });
    const { amount } = events.find((e) => e?.name === "Claimed").args;
    say(`CLAIMED ${ants(amount)} ANTS for ${payout}`);
    return { payout, amount: formatUnits(amount, 8) };
  });

// ------------------------------------------------------------------------------------------------ votes

const mineVote = ([side, amount], o) => {
  if (!["yes", "no"].includes(side) || !(amount === "all" || /^\d+(\.\d{1,8})?$/.test(amount))) {
    stop("say yes or no, and how many ANTS: hashprove mine vote yes 100, or all");
  }
  return onMine(o, async ({ chain, at, me, vote, price }) => {
    const { votes, now } = await mineState(chain, at);
    const v = votes.at(-1);
    if (!v || now >= v.endsAt) stop("no vote is running");
    if (side === "yes" && now >= v.yesUntil) stop(WHY.TooLateForYes());
    const token = new Contract(at.tokenAddress, TOKEN, chain.signer);
    const has = await token.balanceOf(me);
    const units = amount === "all" ? has : parseUnits(amount, 8);
    if (!units || units > has) stop(`${me} has ${ants(has)} ANTS to vote with`);
    say(`The question: count proofs of ${version(v)}? If it passes, they count from ${date(v.endsAt + 77 * DAY)} at the earliest`);
    say(`About it: ${v.about}`);
    say(`Your vote: ${side}, with ${ants(units)} ANTS. They stay locked until ${date(v.endsAt)}, and the vote cannot be taken back`);
    await price(800_000, 1_500_000);
    if ((await token.allowance(me, at.vote)) < units) await send(chain, token, "approve", [at.vote, units]);
    await send(chain, vote, "vote", [v.id, side === "yes", units]);
    say(`VOTED. After the end, get your ANTS back with: hashprove mine unlock`);
    return plain({ vote: v.id, side, amount: formatUnits(units, 8), until: v.endsAt });
  });
};

const mineClose = (_, o) =>
  onMine(o, async ({ chain, at, vote, price }) => {
    const { votes, now } = await mineState(chain, at);
    const v = votes.at(-1);
    if (!v || v.closed) stop("no vote waits to be counted");
    if (now < v.endsAt) stop(`the vote runs until ${date(v.endsAt)}`);
    await price(150_000, 300_000);
    const { events } = await send(chain, vote, "close", [v.id]);
    const { passed } = events.find((e) => e?.name === "VoteClosed").args;
    const listed = events.find((e) => e?.name === "VersionListed");
    say(`${passed ? "ACCEPTED" : "REJECTED"}: ${ants(v.yes)} ANTS said yes, ${ants(v.no)} said no`);
    if (listed) say(`Proofs of ${version(v)} count from ${date(Number(listed.args.from))}`);
    return plain({ vote: v.id, passed, yes: v.yes, no: v.no, ...(listed && { from: listed.args.from }) });
  });

const mineUnlock = ([who], o) =>
  onMine(o, async ({ chain, net, at, me, vote, price }) => {
    const account = who ? await payable(net, who) : me;
    const { votes, now } = await mineState(chain, at, account);
    const over = votes.filter((v) => v.locked && now >= v.endsAt);
    if (!over.length) stop(`${account} has nothing to unlock${votes.at(-1)?.locked ? ` before ${date(votes.at(-1).endsAt)}` : ""}`);
    await price(60_000 * over.length, 150_000 * over.length);
    for (const v of over) await send(chain, vote, "unlock", [v.id, account]);
    const amount = over.reduce((sum, v) => sum + v.locked, 0n);
    say(`UNLOCKED ${ants(amount)} ANTS for ${account}`);
    return { account, amount: formatUnits(amount, 8) };
  });

// ------------------------------------------------------------------------------------------------ for the project

const proposerOnly = (at, me) => {
  if (at.proposer === ZeroAddress) stop("this mine was launched without anybody who could change its list of versions");
  if (me !== at.proposer) stop(`only ${at.proposer} can do this`);
};

const minePropose = ([what], o) => {
  const key = programKey(what);
  const mask = verdictsFor(o.accept ?? PROGRAMS[programName(key)]?.accept);
  const about = o.about ?? stop("--about takes the address of a page with the program's source, its build and its audits");
  return onMine(o, async ({ chain, at, me, vote, price }) => {
    proposerOnly(at, me);
    const { votes, versions } = await mineState(chain, at);
    if (versions.some((v) => v.program === key)) stop(`${program(key)} is on the list already`);
    if (votes.length && !votes.at(-1).closed) stop("the last vote is not closed yet: see hashprove mine status");
    say(`The question to $ANTS holders: count proofs of ${version({ program: key, verdicts: mask })}? The vote runs for 14 days, and yes counts in the first 12`);
    await price(250_000, 600_000);
    await send(chain, vote, "propose", ["0x" + key, mask, about]);
    const v = (await mineState(chain, at)).votes.at(-1);
    say(`PROPOSED: vote ${v.id} takes ${deadlines(v)}`);
    return plain({ vote: v.id, program: key, until: v.endsAt });
  });
};

const mineDrop = ([what], o) => {
  const key = programKey(what);
  return onMine(o, async ({ chain, at, me, vote, price }) => {
    proposerOnly(at, me);
    const { versions, now } = await mineState(chain, at);
    if (!versions.some((v) => v.program === key)) stop(`${program(key)} is not on the list`);
    if (!versions.some((v) => v.program !== key && now >= v.from)) stop("this is the last version that counts, and nobody can stop the mine");
    say(`From now on, proofs of ${program(key)} earn nothing. It takes a new vote to bring it back`);
    await price(60_000, 150_000);
    await send(chain, vote, "drop", ["0x" + key]);
    say(`DROPPED ${program(key)}`);
    return { program: key };
  });
};

const mineCollect = (_, o) =>
  onMine(o, async ({ chain, at, mine, price }) => {
    const { waiting, cut } = await mineState(chain, at);
    if (!waiting && !cut) stop("nothing to collect yet: the first 5 HBAR of the commissions stay in the mine");
    await price(cut ? 250_000 : 50_000, cut ? 1_650_000 : 150_000);
    if (waiting) {
      await send(chain, mine, "payCommission", []);
      say(`COLLECTED ${hbar(waiting)} for ${at.wallet}`);
    }
    const paid = { wallet: at.wallet, hbar: formatUnits(waiting, 8), ants: "0.0" };
    if (!cut) return paid;
    try {
      const { events } = await send(chain, mine, "claim", [at.wallet]);
      const { amount } = events.find((e) => e?.name === "Claimed").args;
      say(`COLLECTED ${ants(amount)} ANTS for ${at.wallet}`);
      return { ...paid, ants: formatUnits(amount, 8) };
    } catch (e) {
      if (!notAllowed(e)) throw e;
      const missing = `${at.wallet} must allow the token ${at.token} first. Until then, its ${ants(cut)} ANTS wait in the mine`;
      if (!waiting) stop(missing);
      say(missing);
      return paid;
    }
  });

const LAUNCH = [1.7, 4]; // dollars. One of them is Hedera's price for a token. What is sent for it and left comes back.

/** Once for each network: the picture, the description, the mine with its votes, and the token. */
async function mineLaunch(_, o) {
  const start = Date.parse(`${o.start}T00:00:00Z`) / 1000;
  const exists = start && new Date(start * 1000).toISOString().startsWith(`${o.start}T`); // 31 February does not
  if (!exists) stop("--start takes the first day, such as 2027-01-31. It begins at midnight UTC");
  const versions = (o.program ?? stop("--program takes a program whose proofs count, again for more")).map((p) => {
    const key = programKey(p);
    return { program: key, verdicts: VERDICTS[PROGRAMS[programName(key)]?.accept] ?? stop(`${p} is not a program that this package knows`) };
  });
  const net = signing(o);
  const made = deployments(net, record(net));
  if (!made.at("AntsMine")) {
    const days = start / DAY - Date.now() / 1000 / DAY;
    if (net.name === "mainnet" && days < 7.01) stop("on mainnet, everybody gets a week to read the rules: choose a later --start");
    if (days > 90) stop("--start can be 90 days from now at most");
  }
  const filled = !made.at("AntsMine");
  const wallet = await payable(net, o["commission-to"] ?? stop("--commission-to takes the account that earns the commissions"), { filled });
  const who = o.proposer ?? stop("--proposer takes the account that can propose versions to $ANTS holders and drop a broken one, or nobody");
  const proposer = who === "nobody" ? ZeroAddress : await payable(net, who, { filled });
  // People know an account by its number, and this is their last chance to see a wrong one.
  const called = (typed, address) => (isEntityId(typed) ? `${typed}, which is ${address}` : address);
  const terms = [
    `the first day is ${o.start}`,
    `$0.001 for each proof, and 0.01% of the ANTS that it earns, go to ${called(o["commission-to"], wallet)}`,
    ...versions.map((v) => `it counts proofs of ${version(v)}`),
    proposer === ZeroAddress ? "nobody can ever change that list" : `only ${called(who, proposer)} can propose further versions to $ANTS holders, and drop a broken one`,
  ];
  say("The terms, and nobody can change them afterwards:");
  for (const t of terms) say(`  ${t}`);
  const files = (made.done.files ??= {});
  const there = made.at("AntsMine") && files.description; // then this only checks, so there is no price to agree to

  return onChain(o, there ? null : () => LAUNCH, async (chain) => {
    const base = addressOf(net, "HashProve", o.hashprove, "--hashprove 0x…");
    await verifyDeployment(chain, base);
    if (!files.description) {
      const ledger = await openLedger(net, chain.signer);
      try {
        const picture = readFileSync(new URL("../assets/ants.svg", import.meta.url));
        files.picture ??= await inscribe(ledger, net, picture, "image/svg+xml", made);
        made.save();
        files.description = await inscribe(ledger, net, Buffer.from(tokenDescription(files.picture)), "application/json", made);
        delete made.done.topics; // from here on, `files` knows where both are
        made.save();
      } finally {
        ledger.close();
      }
    }
    const args = [base, versions.map((v) => ["0x" + v.program, v.verdicts, 0]), proposer, start, wallet, files.description];
    const check = async (address) => {
      await listed(net, `contracts/${address}`);
      return verifyMine(chain, address);
    };
    await deploy(chain, made, [["AntsMine", () => args, chain.tinybars(LAUNCH[1] / 2), check]], say);
    const address = made.at("AntsMine");
    const at = await check(address);
    if (String([at.hashProve, at.versions, at.proposer, at.opensAt, at.wallet, at.memo]) !== String(args)) {
      stop(`the mine at ${address} exists already, with other terms, and nobody can change them. See: hashprove mine status`);
    }
    // What the website shows, and what it asks wallets to sign for. Only a launch that came to its end writes it down.
    await listed(net, `contracts/${at.vote}`);
    const { contract_id: voteId } = await read(net, `/api/v1/contracts/${at.vote}`);
    Object.assign(made.done, { token: at.token, opensAt: at.opensAt, vote: at.vote, voteId });
    made.save();
    say(`mine ${address}${link(net, `contract/${address}`)}`);
    say(`token ANTS ${at.token}${link(net, `token/${at.token}`)}`);
    say(`LAUNCHED: the first day is ${o.start}`);
    return { mine: address, token: at.token, picture: files.picture, description: files.description };
  });
}

/** For the command line: what each command runs, and the options that it takes besides those that all signers take. */
const text = { type: "string" };
export const MINE = {
  "mine status": [mineStatus, { contract: text }],
  "mine open": [mineOpen, { public: { type: "boolean" }, payout: text, contract: text }],
  "mine proof": [mineProof, { public: { type: "boolean" }, payout: text, contract: text }],
  "mine claim": [mineClaim, { payout: text, contract: text }],
  "mine vote": [mineVote, { contract: text }],
  "mine close": [mineClose, { contract: text }],
  "mine unlock": [mineUnlock, { contract: text }],
  "mine launch": [mineLaunch, { start: text, program: { type: "string", multiple: true }, "commission-to": text, proposer: text, hashprove: text }],
  "mine propose": [minePropose, { about: text, accept: text, contract: text }],
  "mine drop": [mineDrop, { contract: text }],
  "mine collect": [mineCollect, { contract: text }],
};
