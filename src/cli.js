#!/usr/bin/env node
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { hexlify, randomBytes } from "ethers";
import { coverage, parseBundle, tokenFile } from "./bundle.js";
import { card, certificate } from "./certificate.js";
import { audit, check, isFolder, programKey, readReceipt } from "./check.js";
import { ownBatch, sealBatches } from "./flashprove2.js";
import { STATUS, deploy, deployPrice, deployments, gas, hashProve, hashProveSteps, openChain, replaceFile, transact, verifyDeployment } from "./contracts.js";
import { history, hostOf, network, pageOf } from "./hedera.js";
import { account } from "./account.js";
import { encodeFile } from "./inscription.js";
import { serveStdio } from "./mcp.js";
import { MINE } from "./mine.js";
import { serve } from "./serve.js";
import { TEXT } from "./texts.js";
import { decodeRecord, encodeRecord, modelAt } from "./records.js";
import { parseReceipt, sealBatch } from "./seal.js";
import { addressOf, hush, inscribe, link, onChain, onLedger, permanentLog, program, publicOn, quote, quoted } from "./terminal.js";
import { record, row, say, signing, tell, verdictsFor } from "./terminal.js";
import { proofHolds } from "./verify.js";
import { Problem, hash32, isEntityId, parseRef, readFile, reject, stop, when } from "./util.js";

const HELP = `hashprove: check that an AI reply came from a committed model, and put that on Hedera

Free, and no key needed:
  check <proof>       check a proof against a model that you name
                        <proof>  a bundle or receipt file, 0.0.TOPIC/N, hcs://1/0.0.TOPIC or nft/0.0.TOKEN/N,
                                 or the folder of a FlashProve 2 batch
                        --model 0.0.TOPIC/N, or --commitment HEX --program KEY. Ask the model's maker for these
                        --request F --reply F --flashprove-proof F --model-files DIR   tie it to your prompt
                        --request F --batch DIR   the same for a FlashProve 2 batch: your requests with their replies
                        --request F --reply F     the same for one reply of a FlashProve 2 batch
                        --allow-within-limits   take WITHIN LIMITS as well as YES
  audit <topic>       read a provider's log, and recompute its running hash from the first message
  inspect <bundle>    show what a proof claims, without checking it
  contract [address]  compare a deployed HashProve, byte for byte, with this package: its code, and what created it
  recover <receipt…>  finish receipts whose seal was sent but not confirmed
  text check <receipt>  since when a sealed text has existed [--text FILE]
  account [name]      make a key, and say how to pay HBAR in: the first payment opens an account for it
                        --keep-password   pick the password too, and keep it on this computer, so that AI apps can seal
  mcp                 let AI apps such as Claude Code or Cursor check texts and proofs. They start it
                        --network mainnet   let them seal texts too, from your own account

Texts (signs with a key):
  text seal <file>    show that a text existed now, without showing it to anybody [--out FILE]
                      your first one also makes a log of your own for them, for about $0.02

Consensus Service (signs with a key):
  topic                                            make a log that nobody can edit or delete
  model   <batch folder | --commitment H> --topic T --name N --program P [--uri U]
  seal    <bundle…> --topic T --program P [--out DIR]      private: publishes one hash for the batch
  seal    <batch folder…> --topic T [--out DIR]            the same for batches of FlashProve 2
  revoke  0.0.TOPIC/N --reason R                   withdraw a model
  publish <bundle> --topic T --program P --public          the whole proof, for everybody
  inscribe <bundle> --program P --public           the whole proof, as a hashinal
            [--collection 0.0.TOKEN | --new-collection NAME] [--name N] [--image F] [--model 0.0.TOPIC/N]
            [--reveal-request F --reveal-reply F]  shows the prompt and the reply to everybody, for good

To seal texts for others, such as the people in your company (signs with a key):
  serve --topic T [--port N] [--host H] [--behind-proxy]   they use it with: --service URL
        [--paid-to 0.0.N] [--processor URL]   have each of them pay $0.001 for a text, with x402: --pay hbar|usdc

Smart contracts (signs with a key):
  deploy                                           the verifier contracts and HashProve
  register --commitment H --program P [--accept yes|within-limits|both] [--uri U]
  settle  <bundle> --model-id 0x… [--task 0x…] --public    check a proof on the chain, on record
  revoke  0x…MODEL-ID --reason R
            [--contract 0x…]                       for the last three, if this package does not know the address

$ANTS, the reward for proofs that you make public (status is free, the rest signs with a key):
  mine status [account]                            check the mine, its token and its votes, and what an account has earned
  mine open   <bundle> --public [--payout ACCOUNT]   decide whom your model's proofs pay, before you show one to anybody
  mine proof  <bundle> --public [--payout ACCOUNT]   earn a share of today's pot. Commission: $0.001, and 0.01% of the ANTS
  mine claim  [--payout ACCOUNT]                   collect what was earned before today
  mine vote   yes|no AMOUNT                        vote on a new version of FlashProve. Your ANTS stay locked until the end
  mine close                                       count the votes when the time is up
  mine unlock [account]                            get the ANTS back after a vote
By the project:
  mine launch --start DATE --program P [--program P] --commission-to ACCOUNT --proposer ACCOUNT|nobody      once
  mine propose <program> --about URL [--accept yes|within-limits|both]      open a vote on a version
  mine drop   <program>                            take a broken version off the list, at once
  mine collect                                     send the commissions to the project's account

Everywhere:  --network mainnet|testnet|local   --mirror URL (again for more; all must agree)   --json
To sign:     the key that "hashprove account" made, or --account NAME (Foundry keystore) or --keystore FILE
             [--password-file F] [--yes]
Exit code:   0 passed or done, 1 the evidence is bad, 2 nothing was decided
Environment: HASHPROVE_MIRROR, HASHPROVE_RPC and (local) HASHPROVE_NODE replace the servers that are asked by default.
             HASHPROVE_SERVICE stands for --service`;

const text = { type: "string" };
const flag = { type: "boolean" };
const NET = { network: text, mirror: { type: "string", multiple: true }, json: flag };
const SIGN = { network: text, account: text, keystore: text, "password-file": text, yes: flag };

// ------------------------------------------------------------------------------------------------ reading

/** The first thing that every pass leaves open, in short. */
const ASK = "ask the model's maker for its record, not whoever sent the proof";

async function runCheck([what], o) {
  const r = await check(what ?? stop("which proof?"), o);
  const spot = ({ topic, sequence, timestamp, payer }) =>
    `${when(timestamp)}, ${sequence ? `message ${sequence} of ` : ""}${topic}, paid by ${payer}`;
  row("verdict", r.verdict);
  row("model", `${r.model ? `${quoted(r.model.name)} (${r.model.ref}), ` : ""}commitment ${r.commitment}`);
  row("program", program(r.program));
  row("proof", `valid: ${r.batch ? "Anthropic's verifier of FlashProve 0.20.0" : "Succinct's SP1 verifier"} accepted it on this computer`);
  row("covers", r.covers);
  row("sealed", r.sealed && spot(r.sealed));
  row("hashscan", r.sealed?.hashscan);
  row("published", r.published && spot(r.published));
  row("hashinal", r.hashinal && spot(r.hashinal));
  quote("withdrawn", r.model?.revoked?.reason);
  say(`${r.verdict === "YES" ? "PASSED" : r.verdict} (${[ASK, ...r.missing.slice(1)].join("; ")})`);
  return r;
}

async function runAudit([topic], o) {
  const a = await audit(topic, o);
  row("log", `${a.topic} on ${a.network}, ${a.messages} messages`);
  row("edits", a.permanent ? "nobody can edit or delete it" : "WARNING: somebody holds an admin key and can delete it");
  row("writers", a.guarded ? "only its key holder" : "WARNING: anybody can write to it");
  for (const m of a.models) {
    row(`model ${m.sequence}`, quoted(m.name));
    row("", `${when(m.timestamp)}, by ${m.payer}, ${m.revoked ? `WITHDRAWN ${when(m.revoked.timestamp)}` : "live"}`);
    row("", `commitment ${m.commitment}`);
    row("", `program ${program(m.program)}`);
    quote("  files at", m.uri);
    quote("  withdrawn", m.revoked?.reason);
  }
  row("seals", a.seals.length && `${a.seals.length}, the last ${when(a.seals.at(-1).timestamp)}`);
  row("texts", a.texts.length && `${a.texts.length} seals for texts, the last ${when(a.texts.at(-1).timestamp)}`);
  row("public", a.proofs.length && `${a.proofs.length} proofs, not checked: ${a.proofs.map((p) => p.sequence).join(", ")}`);
  row("ignored", a.ignored && `${a.ignored} messages that are not HashProve records`);
  row("end", a.runningHash && `running hash ${a.runningHash}`);
  const [first, second] = network(a.network, o.mirror).mirrors;
  const alone = `. This one could hide newer messages. To ask a second as well: --mirror ${first} --mirror URL`;
  const whole = a.messages ? `UNBROKEN from message 1 to ${a.messages}` : "EMPTY: no messages";
  say(`${whole}, as shown by ${a.mirrors.join(" and ")}${second ? "" : alone}`);
  return a;
}

function runInspect([file]) {
  const b = parseBundle(readFile(file ?? stop("which bundle?"), "proof bundle"));
  for (const k of ["verdict", "commitment", "input", "output"]) row(k, b[k]);
  say("NOT CHECKED: anybody can write these values into a file. Use hashprove check.");
  return { verdict: b.verdict, commitment: b.commitment, input: b.input, output: b.output, checked: false };
}

/** Looks for the seal of each receipt, and says for each what it found. */
async function runRecover(files, o) {
  if (!files.length) stop("which receipts?");
  const logs = new Map();
  const receipts = [];
  for (const file of files) {
    const found = { file };
    receipts.push(found);
    try {
      const r = readReceipt(readFile(file, "receipt"));
      if (o.network && r.network !== o.network) stop(`this receipt is for ${r.network}, not for ${o.network}`);
      const net = network(r.network, o.mirror);
      const at = `${r.network} ${r.topic}`;
      if (!logs.has(at)) logs.set(at, history(net, r.topic).then((log) => log.messages.map(decodeRecord)));
      const seal = (await logs.get(at)).find((m) => m?.op === "seal" && m.root === r.root);
      if (!seal) {
        const asked = net.mirrors.map(hostOf).join(" and ");
        const first = "run recover again in a few minutes, or ask another with --mirror, before you seal the proof a second time";
        stop(`its seal is not on ${r.topic}, as ${asked} shows it now. That can be behind: ${first}`);
      }
      finish(file, seal);
      Object.assign(found, { topic: r.topic, sequence: seal.sequence, timestamp: seal.timestamp });
      say(`${file}: sealed ${when(seal.timestamp)}, message ${seal.sequence} of ${r.topic}`);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      found.problem = e.message;
      say(`${file}: ${e.message}`);
    }
  }
  const open = receipts.filter((r) => r.problem).length;
  if (open) throw Object.assign(new Problem(`${open} of ${files.length} receipts could not be finished`), { receipts });
  return { receipts };
}

// ------------------------------------------------------------------------------------------------ writing

/** A proof worth putting on the ledger: valid, and with an answer that counts. */
async function sound(file, key) {
  const b = parseBundle(readFile(file, "proof bundle"));
  const ends = ["YES", "WITHIN LIMITS"].includes(b.verdict) && !b.callStatus && !b.resultStatus;
  if (!ends) reject(`${file}: the verdict is ${b.verdict}`);
  if (!(await proofHolds(key, b))) reject(`${file}: the proof is not valid for the program ${program(key)}`);
  return b;
}

const runTopic = (_, o) =>
  onLedger(o, { topic: 1 }, async (ledger, net) => {
    const topic = await ledger.createTopic("hashprove:1");
    await permanentLog(net, topic);
    say(`topic ${topic}${link(net, `topic/${topic}`)}`);
    return { topic };
  });

async function writeRecord(o, record, only) {
  await permanentLog(signing(o), o.topic);
  const write = async (ledger) => {
    const { sequence } = await ledger.submit(o.topic, record);
    say(`record ${o.topic}/${sequence}`);
    return { topic: o.topic, sequence };
  };
  return onLedger(o, { message: 1 }, write, only);
}

async function runModel([folder], o) {
  const batch = folder && (await ownBatch(folder)); // this also compares the plan with its spec
  return writeRecord(
    o,
    encodeRecord("model", {
      name: o.name ?? stop("--name is missing"),
      commitment: batch ? batch.model : hash32(o.commitment, "--commitment"),
      program: programKey(o.program),
      uri: o.uri,
    }),
  );
}

async function runPublish([file], o) {
  publicOn(o, "A published proof");
  const key = programKey(o.program);
  const b = await sound(file ?? stop("which bundle?"), key);
  return writeRecord(o, encodeRecord("proof", { program: key, proof: b.compact.toString("base64") }));
}

/** Writes into a receipt where its seal stands, with a link for people. */
function finish(file, { sequence, timestamp }) {
  const receipt = { ...JSON.parse(readFileSync(file, "utf8")), sequence };
  receipt.hashscan = pageOf(receipt.network, timestamp);
  replaceFile(file, JSON.stringify(receipt, null, 1) + "\n", 0o600);
}

/** Has the names in a folder on the disk too, so that a power cut takes none of them away. */
function syncFolder(path) {
  if (process.platform === "win32") return; // there, nobody can open a folder
  const fd = openSync(path);
  fsyncSync(fd);
  closeSync(fd);
}

async function runSeal(files, o) {
  if (!files.length) stop("which bundles, or which batch's folder?");
  const folders = files.filter(isFolder).length;
  if (folders && folders < files.length) stop("seal bundles and folders in two calls");
  const key = folders ? null : programKey(o.program);
  const items = [];
  for (const f of files) items.push(folders ? await ownBatch(f) : await sound(f, key));
  const net = signing(o);
  await permanentLog(net, o.topic);
  return onLedger(o, { message: 1 }, async (ledger) => {
    const { root, receipts } = folders ? sealBatches(items) : sealBatch(key, items);
    const out = o.out ?? "receipts";
    mkdirSync(out, { recursive: true, mode: 0o700 });
    // The salts exist nowhere else, so they are on disk before the seal is sent.
    const paths = receipts.map((r, i) => {
      const path = join(out, `${(items[i].input ?? items[i].batch).slice(0, 12)}-${root.slice(0, 8)}-${i}.receipt.json`);
      const receipt = { ...r, network: net.name, topic: o.topic };
      writeFileSync(path, JSON.stringify(receipt, null, 1) + "\n", { mode: 0o600, flag: "wx", flush: true });
      return path;
    });
    syncFolder(out);
    try {
      const { sequence, timestamp } = await ledger.submit(o.topic, encodeRecord("seal", { root }));
      for (const p of paths) finish(p, { sequence, timestamp });
      say(`seal ${o.topic}/${sequence}`);
      for (const p of paths) say(`receipt ${p}  (${folders ? "for every customer of this batch" : "private: give it to this client and nobody else"})`);
      return { topic: o.topic, sequence, receipts: paths };
    } catch (e) {
      e.message += `. The receipts are in ${out}: run hashprove recover on them`;
      throw e;
    }
  });
}

const IMAGES = { ".svg": "svg+xml", ".png": "png", ".webp": "webp", ".jpg": "jpeg", ".jpeg": "jpeg", ".gif": "gif" };

async function runInscribe([file], o) {
  publicOn(o, "A hashinal");
  const [request, reply] = [o["reveal-request"], o["reveal-reply"]];
  if (!request !== !reply) stop("pass --reveal-request and --reveal-reply together, or neither");
  if (o.collection && o["new-collection"]) stop("pass --collection or --new-collection, not both");
  if (o.collection && !isEntityId(o.collection)) stop("--collection takes a token ID, such as 0.0.12345");
  const key = programKey(o.program);
  const bundle = await sound(file ?? stop("which bundle?"), key);
  if (o.model) parseRef(o.model, "--model");
  const kind = o.image && (IMAGES[extname(o.image).toLowerCase()] ?? stop("--image takes an svg, png, webp, jpg or gif"));
  const mime = `image/${kind ?? "svg+xml"}`;
  const picture = o.image ? readFile(o.image, "picture") : Buffer.from(card(bundle));
  const shown = request && { request: tokenFile(request, "request"), reply: tokenFile(reply, "reply") };
  if (shown) coverage(shown.request); // refuses what is no request
  const metadata = (image) => Buffer.from(certificate({ bundle, program: key, name: o.name, image, mime, model: o.model, shown }));

  const count = (f, m) => encodeFile(f, m).messages.length;
  const writes = { topic: 2, message: count(picture, mime) + count(metadata("hcs://1/0.0.1000000000"), "application/json") };
  const mints = o.collection || o["new-collection"];
  if (mints) writes.mint = 1;
  if (o["new-collection"]) writes.collection = 1;

  if (shown) tell(`WARNING: the prompt in ${request} and the reply in ${reply} become public, and nobody can ever take them back`);
  return onLedger(o, writes, async (ledger, net) => {
    const made = deployments(net, record(net));
    const image = await inscribe(ledger, net, picture, mime, made);
    say(`picture ${image}`);
    const uri = await inscribe(ledger, net, metadata(image), "application/json", made);
    await check(uri, { commitment: bundle.commitment, program: key, network: net.name, mirror: o.mirror });
    say(`hashinal ${uri}  (read back and checked)`);
    if (!mints) return { hashinal: uri, image };
    const token = o.collection ?? (await ledger.createCollection(o["new-collection"]));
    if (!o.collection) say(`collection ${token}`);
    const serial = await ledger.mint(token, uri).catch((e) => {
      e.message += `. The hashinal and the collection ${token} are there: run this again with --collection ${token}, and without --new-collection`;
      throw e;
    });
    say(`nft nft/${token}/${serial}${link(net, `token/${token}/${serial}`)}`);
    return { hashinal: uri, image, token, serial };
  });
}

// ------------------------------------------------------------------------------------------------ contracts

async function runContract([address], o) {
  const net = network(o.network ?? "mainnet", o.mirror);
  const chain = await openChain(net);
  try {
    const at = await verifyDeployment(chain, addressOf(net, "HashProve", address, "its address, as in: hashprove contract 0x…"));
    for (const [name, where] of Object.entries(at)) row(name, where);
    say(GENUINE);
    return at;
  } finally {
    chain.close();
  }
}
const GENUINE = "SAME CODE: all three match this package, nobody can delete them, and they judge a real proof correctly";

/** The contract to sign for, once it has proven to be this package's code. */
async function genuine(chain, o) {
  const address = addressOf(chain.net, "HashProve", o.contract);
  await verifyDeployment(chain, address);
  return hashProve(chain, address);
}

const runDeploy = (_, o) =>
  onChain(o, null, async (chain, net, agree) => {
    const made = deployments(net, record(net));
    const steps = hashProveSteps(chain, made.at);
    if (!steps.every(([name]) => made.at(name))) await agree(deployPrice);
    await deploy(chain, made, steps, say);
    const address = made.at("HashProve");
    const at = await verifyDeployment(chain, address);
    say(`HashProve ${address}${link(net, `contract/${address}`)}`);
    say(GENUINE);
    return at;
  });

const runRegister = (_, o) => {
  const accept = verdictsFor(o.accept ?? "yes");
  const args = ["0x" + hash32(o.commitment, "--commitment"), "0x" + programKey(o.program), hexlify(new Uint8Array(32)), accept, o.uri ?? ""];
  return onChain(o, null, async (chain, net, agree) => {
    const contract = await genuine(chain, o);
    const known = await contract.modelIdOf(chain.signer.address, ...args.slice(0, 4));
    const { registeredAt, revokedAt } = await contract.modelOf(known);
    if (registeredAt) stop(`${known} is registered already${revokedAt ? ", and it was withdrawn for good" : ""}`);
    await agree(gas(100_000, 200_000));
    const { events, hash } = await transact(chain, contract, "register", args);
    const { modelId } = events.find((e) => e?.name === "ModelRegistered")?.args ?? stop(`the contract registered nothing in transaction ${hash}`);
    say(`model ${modelId}`);
    return { modelId };
  });
};

async function runRevoke([what], o) {
  const reason = o.reason ?? stop("--reason is missing");
  if (/^0x/.test(what ?? "")) {
    const id = "0x" + hash32(what, "the model ID");
    return onChain(o, null, async (chain, net, agree) => {
      const address = addressOf(net, "HashProve", o.contract);
      if ((await chain.provider.getCode(address)) === "0x") stop(`there is no contract at ${address} on ${net.name}`);
      // A provider must always be able to withdraw a model, so a contract that looks wrong only gets a warning.
      await verifyDeployment(chain, address).catch((e) => tell(`WARNING: ${e.shortMessage ?? e.message}`));
      await agree(gas(60_000, 120_000));
      const contract = hashProve(chain, address);
      const { events, hash } = await transact(chain, contract, "revoke", [id, reason]);
      const said = events.some((e) => e?.name === "ModelRevoked" && e.args.modelId === id);
      if (!said || !(await contract.modelOf(id)).revokedAt) stop(`the contract at ${address} did not withdraw ${id} in transaction ${hash}`);
      say(`withdrawn ${id}`);
      return { modelId: id };
    });
  }
  const { id, number } = parseRef(what, "the model");
  const model = async () => modelAt(await history(signing(o), id), number);
  const { payer, revoked } = await model();
  if (revoked) stop(`${what} is already withdrawn`);
  const written = await writeRecord({ ...o, topic: id }, encodeRecord("revoke", { model: number, reason }), payer);
  if (!(await model()).revoked) stop(`${what} is not withdrawn, although the record ${id}/${written.sequence} is there`);
  say(`withdrawn ${what}`);
  return written;
}

async function runSettle([file], o) {
  publicOn(o, "A settled proof");
  const b = parseBundle(readFile(file ?? stop("which bundle?"), "proof bundle"));
  const id = "0x" + hash32(o["model-id"], "--model-id");
  const task = o.task ? "0x" + hash32(o.task, "--task") : hexlify(randomBytes(32));
  const proof = [id, "0x" + b.input, "0x" + b.output, b.abi];
  return onChain(o, null, async (chain, net, agree) => {
    const contract = await genuine(chain, o);
    // Reading is free. So the contract says first what it would do, and only a yes is paid for.
    const me = chain.signer.address;
    const [taken, used, verdict] = await Promise.all([contract.settledTask(me, task), contract.settledProof(me, proof[1]), contract.check(...proof)]);
    const would = BigInt(taken) ? "TaskAlreadySettled" : used ? "ProofAlreadySettled" : STATUS[Number(verdict)];
    if (would !== "Accepted") reject(`the contract would refuse it: ${would}`);
    await agree(gas(335_000, 2_000_000));
    tell(`task ${task}`);
    const { events, hash, receipt } = await transact(chain, contract, "verify", [task, ...proof]);
    const status = STATUS[Number(events.find((e) => e?.name === "Outcome")?.args.status)];
    if (status !== "Accepted") reject(`the contract refused it: ${status ?? "it says nothing about it"} (transaction ${hash})`);
    say(`SETTLED in ${hash} (${receipt.gasUsed} gas)`);
    return { task, transaction: hash };
  });
}

// ------------------------------------------------------------------------------------------------ start

const PROOF = { program: text, public: flag };
const COMMANDS = {
  check: [runCheck, { batch: text, ...NET, request: text, reply: text, model: text, commitment: text, program: text, "flashprove-proof": text, "model-files": text, "allow-within-limits": flag }],
  audit: [runAudit, NET],
  inspect: [runInspect, { json: flag }],
  contract: [runContract, NET],
  recover: [runRecover, NET],
  mcp: [serveStdio, { network: text, account: text, keystore: text, "password-file": text, service: text }],
  topic: [runTopic, { ...NET, ...SIGN }],
  model: [runModel, { ...NET, ...SIGN, topic: text, name: text, commitment: text, program: text, uri: text }],
  seal: [runSeal, { ...NET, ...SIGN, topic: text, program: text, out: text }],
  revoke: [runRevoke, { ...NET, ...SIGN, reason: text, contract: text }],
  publish: [runPublish, { ...NET, ...SIGN, ...PROOF, topic: text }],
  inscribe: [runInscribe, { ...NET, ...SIGN, ...PROOF, "reveal-request": text, "reveal-reply": text, model: text, name: text, image: text, collection: text, "new-collection": text }],
  deploy: [runDeploy, { ...NET, ...SIGN }],
  register: [runRegister, { ...NET, ...SIGN, commitment: text, program: text, accept: text, uri: text, contract: text }],
  settle: [runSettle, { ...NET, ...SIGN, public: flag, "model-id": text, task: text, contract: text }],
  account: [account, { ...NET, ...SIGN, "keep-password": flag }],
  serve: [serve, { ...NET, ...SIGN, topic: text, port: text, host: text, "paid-to": text, processor: text, "behind-proxy": flag }],
  ...Object.fromEntries(Object.entries(TEXT).map(([name, [run, own]]) => [name, [run, { ...NET, ...(own.pay && SIGN), ...own }]])),
  ...Object.fromEntries(Object.entries(MINE).map(([name, [run, own]]) => [name, [run, { ...NET, ...SIGN, ...own }]])),
};
const CHECKS = ["check", "audit", "contract", "mine status", "text check"];

let command, json;
/** One JSON object, in plain ASCII, so that no terminal finds anything to obey in it. */
const print = (answer) =>
  console.log(JSON.stringify(answer).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));

/** Ends a command that did not do what it should. Nothing as long as a signed transaction gets printed. */
function fail(e) {
  const cut = (text) => String(text).replace(/[0-9a-f]{130,}/gi, "…");
  const known = e instanceof Problem;
  const relay = !known && e?.shortMessage; // only errors of ethers have it: the relay gave no answer, or none that makes sense
  if (!known && !relay) for (const line of cut(e?.stack ?? e).split("\n")) tell(line);
  const bug = `a bug in hashprove, please report it to the project: ${e?.message ?? e}`;
  const reason = cut(known ? e.message : relay ? `the JSON-RPC relay gave no usable answer: ${e.revert?.name ?? relay}` : bug);
  const rejected = known && e.rejected;
  const outcome = rejected ? "FAILED" : CHECKS.includes(command) ? "NO VERDICT" : "STOPPED";
  if (json) print({ result: outcome.toLowerCase().replace(" ", "-"), reason, revoked: e?.revoked, receipts: e?.receipts });
  else {
    quote("withdrawn", e?.revoked?.reason);
    say(`${outcome}: ${reason}`);
  }
  process.exitCode = rejected ? 1 : 2;
  if (!known) process.exit(); // what was open when it broke off would keep the process alive
}

async function main([name, ...args]) {
  const asks = (word) => ["--help", "-h"].includes(word);
  if (!name || name === "help" || asks(name)) return void console.log(HELP);
  if (args.some(asks) || (["mine", "text"].includes(name) && !args.length)) {
    // Not 0, which means that the evidence is good: somebody could name a proof file "--help", and a script would take it for a pass.
    process.exitCode = 2;
    return void console.log(HELP);
  }
  if (["mine", "text"].includes(name)) name = `${name} ${args.shift()}`;
  command = name;
  json = args.includes("--json");
  hush(json);
  try {
    const [run, options] = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : stop(`unknown command: ${name}. Try hashprove help`);
    let parsed;
    try {
      parsed = parseArgs({ args, options, allowPositionals: true });
    } catch (e) {
      stop(e.message);
    }
    const o = { ...parsed.values };
    for (const key of ["flashprove-proof", "model-files", "allow-within-limits", "password-file"]) {
      o[key.replace(/-(.)/g, (_, c) => c.toUpperCase())] = o[key];
    }
    const result = await run(parsed.positionals, o);
    if (json) print({ result: CHECKS.includes(name) ? "passed" : "done", ...result });
  } catch (e) {
    fail(e);
  }
}
// Node ends a crash with exit code 1. Here, that says that the evidence is bad, and a crash says nothing about it.
process.on("uncaughtException", (e) => {
  fail(e);
  process.exit();
});
await main(process.argv.slice(2));
