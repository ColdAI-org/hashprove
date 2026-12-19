// The way from a fingerprint to its place on Hedera, without anything that people see. The visitor's wallet signs and pays, twice the
// first time: once for a log of their own, and once for the seal.
import { openTill, pause, settle } from "./approval.js";
import { MEMO, PRICES } from "./ledger.js";
import { makeLog, writeTo } from "./transaction.js";

export { NotEnough } from "./approval.js";

/** An error after which a look at Hedera can still find the seal. */
const unclear = (message) => Object.assign(new Error(message), { unclear: true });

/** Where the message of a transaction stands. */
async function placeOf(mirror, network, topic, { timestamp }, every) {
  for (let tries = 0; tries < 20; tries++, await pause(every)) {
    const sequence = await mirror.sequence(topic, timestamp).catch((e) => (/another log/.test(e.message) ? Promise.reject(e) : null));
    if (sequence) return { network, topic, sequence, timestamp, index: 0, path: [] };
  }
  throw unclear("Hedera has your seal, but its public server does not show it yet. Reload this page in a minute.");
}

/**
 * @param notes what this browser keeps: `log(account)`, `setLog(account, topic)` and `pending(what)`
 * The others are those of `openTill`.
 */
export async function seal({ network, mirror, wallet, account: number, leaf, notes, tell, signal, every = 2 }) {
  const account = await mirror.account(number);
  const till = await openTill({ network, mirror, wallet, account, note: notes.pending, tell, signal, every });
  let topic = await mirror.findLog(account, notes.log(number));
  till.needs((topic ? 0 : PRICES.log[0]) + PRICES.seal[0]);

  if (!topic) {
    topic = (await till.send("log", makeLog, { memo: MEMO, key: account.key }, PRICES.log[1])).entity;
    notes.setLog(number, topic);
  }
  const message = `{"p":"hashprove","v":1,"op":"texts","root":"${leaf}"}`;
  return placeOf(mirror, network, topic, await till.send("seal", writeTo, { topic, message }, PRICES.seal[1], { topic }), every);
}

/** Looks for what the visitor approved before this page was loaded again. Null: it was only the log, and the seal is still to do. */
export async function resume({ mirror, pending, notes, signal, every = 2 }) {
  const found = await settle(mirror, pending, { every, signal });
  if (pending.kind === "seal") return placeOf(mirror, pending.network, pending.topic, found, every);
  notes.setLog(pending.account, found.entity);
  return null;
}
