// The way from a fingerprint to its place on Hedera, without anything that people see. The visitor's wallet signs and pays, twice the
// first time: once for a log of their own, and once for the seal. A phone can throw the page away while the wallet is open. So
// before each approval, the page writes down what it is about to ask for, and afterwards looks at Hedera itself for the result.
import { MEMO, PRICES } from "./ledger.js";
import { VALID, makeLog, writeTo } from "./transaction.js";

const LATE = 15; // seconds. So long can Hedera's public server need to show what came in at the last moment
const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));
/** An error after which a look at Hedera can still find the seal. */
const unclear = (message) => Object.assign(new Error(message), { unclear: true });

/** What a wallet's answer has for the transaction, in the spelling of the mirror node. Some wallets pick an ID of their own. */
const idIn = (answer) => /^(0\.0\.\d+)@(\d+)\.(\d+)$/.exec(answer?.transactionId ?? "");
const idOf = (payer, seconds, nanos) => `${payer}-${seconds}-${String(nanos).padStart(9, "0")}`;

export class NotEnough extends Error {
  constructor(account, dollars, has) {
    super(`Your account ${account} has ${has} HBAR, which is too little.`);
    Object.assign(this, { account, dollars });
  }
}

/** Waits for what became of a transaction. `answered`: the wallet's own answer, if this page still gets one. */
async function settle(mirror, { id, until }, { answered, every, signal }) {
  let declined = false;
  let error;
  let left = 10; // seconds. Other errors than a "no" can also come after the transaction went out, so keep looking for a while
  answered?.then(
    (answer) => {
      const [, payer, seconds, nanos] = idIn(answer) ?? [];
      if (payer) id = idOf(payer, seconds, nanos);
    },
    (e) => {
      error = String(e?.message ?? e).replace(/[.\s]*$/, "");
      declined = /reject|declin|denied|cancel/i.test(error);
    },
  );
  const end = Date.now() + (until - (await mirror.now()) + LATE) * 1000;
  for (; ; await pause(every)) {
    signal?.throwIfAborted();
    const found = await mirror.outcome(id).catch(() => null); // a phone that comes back may have no network yet
    if (found?.refused) throw new Error(`Hedera did not take it: ${found.refused}.`);
    if (found) return found;
    if (declined) throw new Error("You declined it in HashPack.");
    if (error && (left -= every) < 0) throw new Error(`HashPack could not do it: ${error}.`);
    if (Date.now() > end) throw Object.assign(new Error("Nobody approved it in HashPack within three minutes."), { silent: true });
  }
}

/** Where the message of a transaction stands. */
async function placeOf(mirror, network, topic, { timestamp }, every) {
  for (let tries = 0; tries < 20; tries++, await pause(every)) {
    const sequence = await mirror.sequence(topic, timestamp).catch((e) => (/another log/.test(e.message) ? Promise.reject(e) : null));
    if (sequence) return { network, topic, sequence, timestamp, index: 0, path: [] };
  }
  throw unclear("Hedera has your seal, but its public server does not show it yet. Reload this page in a minute.");
}

/**
 * @param wallet `ask(account, transaction, sent)` has the wallet sign it and hand it in
 * @param notes what this browser keeps: `log(account)`, `setLog(account, topic)` and `pending(what)`
 * @param tell called with "log" or "seal" before the wallet asks for it, and once more with the request when the wallet can see it
 * @param signal stops it all: nothing more is asked for
 * @param every seconds between two looks at Hedera
 */
export async function seal({ network, mirror, wallet, account: number, leaf, notes, tell, signal, every = 2 }) {
  const [account, perDollar, nodes] = await Promise.all([mirror.account(number), mirror.tinybars(), mirror.nodes()]);
  let topic = await mirror.findLog(account, notes.log(number));
  const needs = (topic ? 0 : PRICES.log[0]) + PRICES.seal[0];
  if (account.tinybars < needs * 1.5 * perDollar) throw new NotEnough(number, needs, (account.tinybars / 1e8).toFixed(2));

  /** Has the wallet sign one transaction, and waits for what becomes of it. */
  async function send(kind, make, what) {
    const now = await mirror.now();
    signal?.throwIfAborted();
    const start = [now - 1, Math.floor(Math.random() * 1e9)];
    const pending = { kind, network, account: number, topic, id: idOf(number, ...start), until: start[0] + VALID };
    notes.pending(pending);
    tell(kind);
    const transaction = make({ payer: number, start, nodes, most: Math.ceil(PRICES[kind][1] * perDollar) }, what);
    const answered = wallet.ask(number, transaction, (request) => signal?.aborted || tell(kind, request));
    return settle(mirror, pending, { answered, every, signal });
  }

  if (!topic) {
    topic = (await send("log", makeLog, { memo: MEMO, key: account.key })).entity;
    notes.setLog(number, topic);
  }
  const message = `{"p":"hashprove","v":1,"op":"texts","root":"${leaf}"}`;
  return placeOf(mirror, network, topic, await send("seal", writeTo, { topic, message }), every);
}

/** Looks for what the visitor approved before this page was loaded again. Null: it was only the log, and the seal is still to do. */
export async function resume({ mirror, pending, notes, signal, every = 2 }) {
  const found = await settle(mirror, pending, { every, signal });
  if (pending.kind === "seal") return placeOf(mirror, pending.network, pending.topic, found, every);
  notes.setLog(pending.account, found.entity);
  return null;
}
