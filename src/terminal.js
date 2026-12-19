// What all commands share: how they print, whose key signs, what it may cost, and where the contracts are.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAddress, isAddress } from "ethers";
import { programName } from "./check.js";
import { openChain } from "./contracts.js";
import { history, listed, network } from "./hedera.js";
import { decodeFile, encodeFile, locator } from "./inscription.js";
import { confirmMainnet, unlock } from "./keystore.js";
import { openLedger, price } from "./ledger.js";
import { isEntityId, stop, visible } from "./util.js";

let quiet = false;
export const hush = (on) => (quiet = on);
/** Prints a line of the result. With --json, nobody sees it. */
export const say = (line = "") => quiet || console.log(visible(line));
/** Prints a line that has to be seen in every mode: what it costs, what gets sent, and warnings. */
export const tell = (line) => console.error(visible(line));
export const row = (label, value) => value && say(`${label.padEnd(11)} ${value}`);
export const quoted = (text) => JSON.stringify(text);
/** A stranger's words, in quotes, and broken so that none of them starts a line, where our own words stand. */
export function quote(label, text) {
  if (!text) return;
  const parts = quoted(text).match(/[ -~]{1,66}|.{1,33}/gu); // no wider than 66 columns
  parts.forEach((part, i) => row(i ? "" : label, part));
}
export const program = (key) => (programName(key) ? `${programName(key)} (${key.slice(0, 12)}…)` : key);
/** Rounded up, so that nothing costs more than it says here. */
export function dollars(n) {
  const digits = n < 0.01 ? 4 : 2;
  return "$" + (Math.ceil(n * 10 ** digits - 1e-9) / 10 ** digits).toFixed(digits);
}

/** Which verdicts count, as the contracts write it. */
export const VERDICTS = { yes: 2, "within-limits": 4, both: 6 };
export const verdictsFor = (text) =>
  Object.hasOwn(VERDICTS, text ?? "") ? VERDICTS[text] : stop("--accept takes yes, within-limits or both");

export function publicOn(o, what) {
  if (o.public) return;
  stop(
    `${what} is public and permanent. If it was made with FlashProve 0.16, it also gives away how long the prompt and reply are. ` +
      "Add --public if you want that. To keep them private, use seal.",
  );
}
export const signing = (o) => network(o.network ?? stop("say where: --network testnet or --network mainnet"), o.mirror);

const tellPrice = (net, [about, most], payer) => tell(`${net.name}: about ${dollars(about)} and at most ${dollars(most)}, from ${payer}`);

/**
 * Opens the ledger for writing. `writes`: how many of each kind, or a function that finds out. `only`: the one account that
 * this makes sense for.
 */
export async function onLedger(o, writes, work, only) {
  const net = signing(o);
  const ledger = await openLedger(net, await unlock(o));
  try {
    if (only && ledger.account !== only) stop(`only ${only} can do this, and this key is the one of ${ledger.account}`);
    tellPrice(net, price(typeof writes === "function" ? await writes(ledger, net) : writes), ledger.account);
    if (net.name === "mainnet") await confirmMainnet(o.yes);
    return await work(ledger, net);
  } finally {
    ledger.close();
  }
}

/** Opens the chain for signing. Without a `cost`, `work` calls `agree(cost)` itself, once it knows what it will do. */
export async function onChain(o, cost, work) {
  const net = signing(o);
  const chain = await openChain(net, await unlock(o));
  const { address } = chain.signer;
  const agree = async (cost) => {
    const [about, most] = cost(chain);
    tellPrice(net, [about, most], address);
    const short = Number(chain.tinybars(most)) / 1e8 - Number(await chain.provider.getBalance(address)) / 1e18;
    if (short > 0) stop(`${address} has too little HBAR for this: send it ${Math.ceil(short * 100) / 100} HBAR more`);
    if (net.name === "mainnet") await confirmMainnet(o.yes);
  };
  try {
    if (cost) await agree(cost);
    return await work(chain, net, agree);
  } finally {
    chain.close();
  }
}

/** Waits for a new topic to show up, and insists that nobody can change it and that writing to it costs no extra. */
export async function permanentLog(net, topic) {
  if (!isEntityId(topic)) stop("--topic takes a topic ID, such as 0.0.12345");
  await listed(net, `topics/${topic}`);
  const log = await history(net, topic);
  if (!log.permanent) stop(`${topic} has an admin key, so its records could be deleted. Make one with: hashprove topic`);
  if (!log.guarded) stop(`anybody can write to ${topic}. Make a topic of your own with: hashprove topic`);
  if (log.priced) stop(`${topic} can charge a fee of its own for every message. Make one without with: hashprove topic`);
  return log;
}

/**
 * Writes a file as a hashinal, reads it back, and returns its address. `made` remembers the topic of each file, so that
 * a run that broke off goes on where it stopped, and the same file is never paid for twice.
 */
export async function inscribe(ledger, net, bytes, type, made) {
  const { memo, messages } = encodeFile(bytes, type);
  const topics = (made.done.topics ??= {});
  let there = [];
  if (topics[memo]) there = (await permanentLog(net, topics[memo])).messages.map((m) => m.bytes.toString());
  else {
    topics[memo] = await ledger.createTopic(memo);
    made.save();
  }
  const topic = topics[memo];
  const left = messages.filter((m) => !there.includes(m));
  try {
    for (let i = 0; i < left.length; i += 10) await Promise.all(left.slice(i, i + 10).map((m) => ledger.submit(topic, m)));
  } catch (e) {
    e.message += `. Run the same command again: it goes on with what is still missing in ${topic}`;
    throw e;
  }
  if (!decodeFile(await permanentLog(net, topic)).file.equals(bytes)) stop(`the file in ${topic} reads back differently`);
  return locator(topic);
}

export const record = (net) => join("deployments", `${net.name}.json`);

/** Where a contract is: as given, or as deployed from this folder, or as this package ships with it. */
export function addressOf(net, name, given, option = "--contract 0x…") {
  let address = given;
  for (const path of [record(net), new URL(`../deployments/${net.name}.json`, import.meta.url)]) {
    try {
      address ??= JSON.parse(readFileSync(path, "utf8")).contracts[name].address;
    } catch {}
  }
  if (!address) stop(`no ${name} contract is known on ${net.name}: pass ${option}`);
  return isAddress(address) ? getAddress(address) : stop(`not a contract address: ${address}`);
}

export const link = (net, path) => (net.explorer ? `  ${net.explorer}/${path}` : "");
