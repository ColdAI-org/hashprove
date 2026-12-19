// `hashprove text`: seals a text from the signer's own account, and checks such a seal. A check is free and needs no key.
// Somebody else can also run a service for it, such as a company for its people. Then that service seals the text.
import { existsSync, writeFileSync } from "node:fs";
import { listed, network } from "./hedera.js";
import { confirmMainnet, unlock } from "./keystore.js";
import { findLog, makeLog, sealInto } from "./log.js";
import { dollars, onLedger, quote, row, say, tell } from "./terminal.js";
import { checkText, parseTextReceipt, prepareText, requestSeal, serviceOf, textReceipt } from "./text.js";
import { Problem, readFile, reject, stop, when } from "./util.js";
import { readBill, signPayment } from "./x402.js";

const LIMITS = "It does not show who or which model wrote it";
const size = (text) => `${Buffer.byteLength(text).toLocaleString("en-US")} bytes`;

function textIn(path) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFile(path, "text"));
  } catch (e) {
    if (e instanceof Problem) throw e;
    return stop(`${path} is not a text file`);
  }
}

function print({ text, timestamp, network, topic, sequence, hashscan }) {
  row("text", size(text));
  quote("", text.length > 300 ? `${text.slice(0, 300).toWellFormed()}…` : text);
  row("sealed", `${when(timestamp)}, message ${sequence} of ${topic} on ${network}`);
  row("hashscan", hashscan);
}

/** A seal on a network for trying things out shows little, so nobody should take one for the real thing. */
function expected(name, o) {
  if (name !== (o.network ?? "mainnet")) stop(`this receipt is for ${name}: add --network ${name} if that is the network you want`);
}

/** Seals a text in the log that the signer's account keeps for that. */
function sealOwn(text, o) {
  const kept = prepareText(text);
  let topic;
  const writes = async (ledger, net) => {
    topic = await findLog(net, ledger);
    if (!topic) tell("This is the first text from this account here, so a log of your own gets made for it. That costs extra, once");
    return topic ? { message: 1 } : { topic: 1, message: 1 };
  };
  return onLedger(o, writes, async (ledger, net) => {
    topic ??= await makeLog(net, ledger);
    return textReceipt(kept, await sealInto(ledger, net, topic, { first: 0 })(kept.leaf));
  });
}

/** Pays a service for a text from the signer's own account, if it asks for that. */
const payer = (o) => async (header) => {
  const bill = await readBill(header, o.pay, o.mirror);
  tell(`${bill.net.name}: this text costs ${dollars(bill.price)}, paid in ${o.pay.toUpperCase()} to ${bill.offer.payTo}`);
  const wallet = await unlock(o);
  if (bill.net.name === "mainnet") await confirmMainnet(o.yes);
  return signPayment(bill, wallet);
};

async function sealFile([path, ...more], o) {
  if (!path || more.length) stop("name one text file");
  const service = serviceOf(o.service);
  if (o.pay !== undefined && !["hbar", "usdc"].includes(o.pay)) stop("--pay takes hbar or usdc");
  if (o.pay && !service) stop("--pay is for a service that asks for money: add --service URL, or leave out --pay");
  const out = o.out ?? `${path}.seal.json`;
  if (existsSync(out)) stop(`${out} exists already. Say where to put the receipt: --out FILE`);
  const text = textIn(path);
  const bytes = await (service ? requestSeal(text, service, o.pay && payer(o)) : sealOwn(text, o));
  writeFileSync(out, bytes, { flag: "wx", mode: 0o600 }); // first of all: without it, the seal is worth nothing
  row("receipt", `${out}. Keep it: nobody can check the seal without it. It holds the text`);
  const { network: name, topic, sequence } = parseTextReceipt(bytes);
  expected(name, o);
  await listed(network(name, o.mirror), `topics/${topic}/messages/${sequence}`);
  const { text: _, ...checked } = await checkText(bytes, { mirrors: o.mirror });
  print({ text, ...checked });
  say(`SEALED. Whoever has the receipt can check that this text existed then. ${LIMITS}`);
  return { receipt: out, ...checked };
}

async function checkFile([path, ...more], o) {
  if (!path || more.length) stop("name one receipt");
  const bytes = readFile(path, "receipt");
  expected(parseTextReceipt(bytes).network, o);
  const r = await checkText(bytes, { mirrors: o.mirror });
  print(r);
  if (o.text !== undefined && textIn(o.text) !== r.text) reject(`the sealed text is not the one in ${o.text}`);
  say(`UNCHANGED since ${when(r.timestamp)}, as shown by ${r.mirrors.join(" and ")}. ${LIMITS}`);
  return r;
}

/** Command name to what it runs and which options of its own it takes. */
export const TEXT = {
  "text seal": [sealFile, { out: { type: "string" }, service: { type: "string" }, pay: { type: "string" } }],
  "text check": [checkFile, { text: { type: "string" } }],
};
