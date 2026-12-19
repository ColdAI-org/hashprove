// Votes of $ANTS holders, without anything that people see. The visitor's wallet signs and pays, twice: once to let the contract take
// the $ANTS that vote, and once for the vote itself. Afterwards, anybody can have the contract give them back.
import { openTill, pause, settle } from "./approval.js";
import { encode, whyNot } from "./mine.js";
import { allow, callContract } from "./transaction.js";

/** Dollars: about, and at most. */
export const PRICES = { allow: [0.05, 0.25], vote: [0.01, 0.1], unlock: [0.01, 0.1] };
const GAS = { vote: 250_000, unlock: 250_000 }; // measured on testnet: 76,000 and 50,000. Only what is used costs something

/** What somebody types as an amount of $ANTS, in its smallest units. Undefined: it is no amount. */
export function unitsIn(text) {
  const [, whole, part = ""] = /^(\d{1,8})(?:\.(\d{1,8}))?$/.exec(text.replaceAll(",", "").trim()) ?? [];
  return whole && BigInt(whole + part.padEnd(8, "0"));
}

/** Asks the contract first what it would say, which is free. Hedera's public server can be a few seconds behind its nodes. */
async function wouldTake(mirror, address, data, from, every) {
  for (let tries = 0; ; tries++, await pause(every)) {
    try {
      return await mirror.call(address, data, from);
    } catch (e) {
      if (tries < 5) continue;
      throw e.data ? new Error(whyNot(e.data) ?? `The contract refuses it (${e.data.slice(0, 10)}).`) : e;
    }
  }
}

/**
 * Votes, and returns what the transaction left on Hedera.
 * @param mine `openMine`
 * @param contract the votes, as { address: "0x...", id: "0.0.12345" }
 * @param ballot { vote: its number, yes: true or false, units: how many, or null for all that the account has }
 * @param said gets the ballot once its amount is known, before the wallet asks for anything
 * The others are those of `openTill`.
 */
export async function castVote({ network, mirror, mine, token, contract, wallet, account: number, ballot, said, note, tell, signal, every = 2 }) {
  const account = await mirror.account(number);
  const { address, holds } = await mine.accountOf(number);
  const units = ballot.units ?? holds;
  if (!holds) throw new Error(`Your account ${number} has no $ANTS, and one $ANTS is one vote.`);
  if (units > holds) throw Object.assign(new Error(`Your account ${number} has fewer $ANTS than that.`), { holds });
  said?.({ ...ballot, units });

  const till = await openTill({ network, mirror, wallet, account, note, tell, signal, every });
  const allowed = (await mirror.allows(number, token, contract.id)) >= units;
  till.needs((allowed ? 0 : PRICES.allow[0]) + PRICES.vote[0]);
  const rest = { vote: ballot.vote, yes: ballot.yes, units: String(units) };
  if (!allowed) await till.send("allow", allow, { token, spender: contract.id, amount: units }, PRICES.allow[1], rest);
  const data = encode("vote", ballot.vote, ballot.yes, units);
  await wouldTake(mirror, contract.address, data, address, every);
  return till.send("vote", callContract, { contract: contract.id, gas: GAS.vote, data }, PRICES.vote[1], rest);
}

/** Gets back what an account has in votes that are over. `ended`: their numbers. Returns how much it was. */
export async function takeBack({ network, mirror, mine, contract, wallet, account: number, ended, note, tell, signal, every = 2 }) {
  const account = await mirror.account(number);
  const { address, locked } = await mine.accountOf(number, ended);
  const still = ended.filter((_, i) => locked[i]);
  if (!still.length) throw new Error(`Your account ${number} has no $ANTS in a vote that is over.`);
  const till = await openTill({ network, mirror, wallet, account, note, tell, signal, every });
  till.needs(still.length * PRICES.unlock[0]);
  for (const vote of still) {
    const data = encode("unlock", vote, address);
    await wouldTake(mirror, contract.address, data, address, every);
    await till.send("unlock", callContract, { contract: contract.id, gas: GAS.unlock, data }, PRICES.unlock[1]);
  }
  return locked.reduce((sum, units) => sum + units, 0n);
}

/** Looks for what the visitor approved before this page was loaded again. Returns whether there is something left to do. */
export async function resume({ mirror, pending, signal, every = 2 }) {
  await settle(mirror, pending, { every, signal });
  return pending.kind === "allow";
}
