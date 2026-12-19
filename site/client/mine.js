// The $ANTS mine and its votes, as Hedera shows them: what to ask the two contracts, and how to read their answers. Contracts speak in
// words of 32 bytes. A library for that would be larger than this whole page, so test/miners.test.mjs compares all of this with one.
import { unhex } from "./texts.js";

export const DAY = 86_400;
export const QUARTER = 91; // days
const LAST_WORD = 2 * DAY; // the end of a vote, when only no counts

/** The first four bytes of each call. */
const CALLS = {
  proofsOn: "613a1269",
  reward: "a9fb763c",
  pot: "c1eecdc6",
  earned: "008cc262",
  versions: "f8b1cb3c",
  votes: "e168c3ec",
  locked: "24ef458a",
  vote: "b697977c",
  unlock: "f1d2ec1d",
};
/** Why the votes refuse somebody, by the first four bytes of the error. */
const WHY = {
  "25a36951": "In the last two days of a vote, only no counts.",
  bbaafa2c: "This vote is over.",
  "72907da7": "This vote is still running.",
  "1b50c191": "This account has no $ANTS in this vote.",
  "5619382c": "Hedera did not let the contract take your $ANTS.",
};
export const whyNot = (data = "") => WHY[data.slice(2, 10)];
const NOT_OPEN = "0xddafad98"; // what the mine answers before its first day, when somebody asks what an account has earned

/** A call, with numbers, addresses, and true or false. */
export const encode = (name, ...values) => `0x${CALLS[name]}${values.map((v) => BigInt(v).toString(16).padStart(64, "0")).join("")}`;

const wordsOf = (hex) => hex.slice(2).match(/.{64}/g) ?? [];
const units = (word) => BigInt(`0x${word}`);
const num = (word) => Number(units(word));

/** A list of { program, verdicts, from }: the answer begins with its place and its length. */
export function versionsIn(hex) {
  const w = wordsOf(hex);
  return Array.from({ length: num(w[1]) }, (_, i) => {
    const [program, verdicts, from] = w.slice(2 + 3 * i);
    return { program, verdicts: num(verdicts), from: num(from) };
  });
}

/** The same for votes. Each has a text of any length, so the list begins with the places of its entries. */
export function votesIn(hex) {
  const w = wordsOf(hex);
  return Array.from({ length: num(w[1]) }, (_, id) => {
    const at = 2 + num(w[2 + id]) / 32;
    const [program, verdicts, endsAt, closed, passed, yes, no, place] = w.slice(at);
    const text = at + num(place) / 32;
    const about = w.slice(text + 1).join("").slice(0, 2 * num(w[text]));
    const until = { endsAt: num(endsAt), yesUntil: num(endsAt) - LAST_WORD };
    return { id, program, verdicts: num(verdicts), ...until, closed: !!num(closed), passed: !!num(passed), yes: units(yes), no: units(no), about: about && new TextDecoder().decode(unhex(about)) };
  });
}

/**
 * @param mine and `vote`: the two contracts (0x...), `token`: $ANTS (0.0.12345), `opensAt`: when the first day begins. They come from
 *        the build and not from the mirror node. So a mirror node that lies can show wrong numbers, but nobody signs for a wrong contract
 */
export function openMine(mirror, { mine, vote, token, opensAt }) {
  const ask = async (to, name, ...values) => mirror.call(to, encode(name, ...values));
  const one = async (...call) => wordsOf(await ask(...call));
  const proofsOn = async (day) => num((await one(mine, "proofsOn", day))[0]);
  const earned = (who) => one(mine, "earned", who).catch((e) => (e.data === NOT_OPEN ? ["0", "0"] : Promise.reject(e)));
  return {
    /** What is going on now. The days count from zero, and `day` is below zero before the first one. */
    async state() {
      const [now, minted, versions, votes] = await Promise.all([mirror.now(), mirror.minted(token), ask(vote, "versions"), ask(vote, "votes")]);
      const day = Math.floor((now - opensAt) / DAY);
      const at = Math.max(day, 0);
      const [[pot], [reward], proofs] = await Promise.all([one(mine, "pot", at), one(mine, "reward", at), day < 0 ? 0 : proofsOn(day)]);
      return { now, day, minted, versions: versionsIn(versions), votes: votesIn(votes), pot: units(pot), reward: units(reward), proofs };
    },

    /** How many proofs each of these days had. */
    proofsOn: (days) => Promise.all(days.map(proofsOn)),

    /** What an account has here: in its own hands, ready to claim, and in the votes with these numbers. */
    async accountOf(id, votes = []) {
      const { address } = await mirror.account(id);
      const [holds, [ready, shares], ...locked] = await Promise.all([
        mirror.holds(id, token),
        earned(address),
        ...votes.map(async (v) => units((await one(vote, "locked", v, address))[0])),
      ]);
      return { id, address, holds, ready: units(ready), shares: num(shares), locked };
    },
  };
}
