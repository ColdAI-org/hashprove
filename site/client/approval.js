// Has the visitor's wallet sign a transaction and waits for what becomes of it, without anything that people see. A phone can throw the
// page away while the wallet is open. So before each approval, the page writes down what it is about to ask for, and afterwards looks at
// Hedera itself for the result.
import { VALID } from "./transaction.js";

const LATE = 15; // seconds. So long can Hedera's public server need to show what came in at the last moment
export const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

/** What a wallet's answer has for the transaction, in the spelling of the mirror node. Some wallets pick an ID of their own. */
const idIn = (answer) => /^(0\.0\.\d+)@(\d+)\.(\d+)$/.exec(answer?.transactionId ?? "");
const idOf = (payer, seconds, nanos) => `${payer}-${seconds}-${String(nanos).padStart(9, "0")}`;

export class NotEnough extends Error {
  constructor(account, dollars, has) {
    super(`Your account ${account} has ${has} HBAR, which is too little.`);
    Object.assign(this, { account, dollars });
  }
}

/**
 * Waits for what became of a transaction.
 * @param pending what `openTill` wrote down before the wallet got to see it
 * @param answered the wallet's own answer, if this page still gets one
 */
export async function settle(mirror, { id, until }, { answered, every, signal }) {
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

/**
 * What one account pays with, for one or more transactions.
 * @param wallet `ask(account, transaction, sent)` has the wallet sign it and hand it in
 * @param account what the mirror node says about the account
 * @param note gets what this browser has to keep while the wallet is open
 * @param tell called with the kind of transaction before the wallet asks for it, and once more with the request when the wallet can see it
 * @param signal stops it all: nothing more is asked for
 * @param every seconds between two looks at Hedera
 */
export async function openTill({ network, mirror, wallet, account, note, tell, signal, every = 2 }) {
  const [perDollar, nodes] = await Promise.all([mirror.tinybars(), mirror.nodes()]);
  return {
    /** Stops if the account has less than it will take, with some room for a change of the price. */
    needs(dollars) {
      if (account.tinybars < dollars * 1.5 * perDollar) throw new NotEnough(account.id, dollars, (account.tinybars / 1e8).toFixed(2));
    },
    /**
     * Has the wallet sign one transaction, and waits for what becomes of it.
     * @param make makes its bytes from who pays, the time, the nodes and the most that it may cost, and from `what` it is about
     * @param most dollars
     * @param extra what a page that was loaded again has to know besides
     */
    async send(kind, make, what, most, extra) {
      const now = await mirror.now();
      signal?.throwIfAborted();
      const start = [now - 1, Math.floor(Math.random() * 1e9)];
      const pending = { kind, network, account: account.id, ...extra, id: idOf(account.id, ...start), until: start[0] + VALID };
      note(pending);
      tell(kind);
      const transaction = make({ payer: account.id, start, nodes, most: Math.ceil(most * perDollar) }, what);
      const answered = wallet.ask(account.id, transaction, (request) => signal?.aborted || tell(kind, request));
      return settle(mirror, pending, { answered, every, signal });
    },
  };
}
