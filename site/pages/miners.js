import { html } from "../html.js";
import { QUARTERS, antIn, number, potOf, row } from "./ants.js";
import { NOT_ANT, NOT_ANT_SHORT, doing, drawn, lamp, layout, more, soon } from "./parts.js";

const DAY = 86_400;
const MOST = 100_000_000; // the smallest units in one of them. The mine stops when the pot of a day is less than a thousand units

/** Every quarter in which the mine has something to give. */
export function quarters(a) {
  const all = [];
  for (let i = 1; Math.floor(potOf(a, i) * MOST) >= 1000; i++) all.push({ quarter: i, pot: potOf(a, i), starts: a.opensAt && a.opensAt + (i - 1) * a.quarterDays * DAY });
  return all;
}

const date = (seconds) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** A pot for people. The last ones are so small that two digits would show a zero. */
const amount = (n) => (n >= 1 ? number(n, 2) : n.toFixed(8).replace(/0+$/, ""));

/** A line from a beginning to an end, with an ant on it that shows how far it is. client/miners.js moves the ant. */
const trail = (id, from, to) => html`<div class="trail" id="${id}" hidden>
        ${drawn(html`<svg viewBox="0 0 600 30" aria-hidden="true"><path class="way" d="M0 15h600"/><path class="done" d="M0 15h0"/><use href="#ant" x="-13" y="-14" width="26" height="28" transform="translate(0 15) rotate(90)"/></svg>`)}
        <p class="small"><span>${from}</span><span>${to}</span></p>
      </div>`;

const tile = (name, what, value, note) => html`<div data-tile="${name}"><dt>${what}</dt><dd>${value}</dd><dd class="small">${note}</dd></div>`;

/** The mine, live: its numbers, the halving, and the votes. The script reads all of it from Hedera, in the visitor's own browser. */
export function miners(c, { assets, logo, programs }) {
  const a = c.ants;
  const { contract, token, maxSupply, quarterDays, fullDay, commission, cut, opensAt } = a;
  const live = contract && token && { mine: contract, token, vote: a.vote, "vote-id": a.voteId, opens: opensAt };
  const names = Object.fromEntries(Object.entries(programs).map(([name, { vkey, flashprove }]) => [vkey, [name, flashprove]]));
  const all = quarters(a);
  const first = all[0].pot;
  return layout(c, {
    path: "/miners",
    title: "HashProve miners: the $ANTS mine on Hedera, live",
    description: `What the $ANTS mine pays today, when it halves next, and what its holders vote on. ${NOT_ANT_SHORT}`,
    assets,
    body: html`<svg class="hide" aria-hidden="true">${antIn(logo)}</svg>
<div class="wide board" id="miners" data-network="${c.network ?? "mainnet"}" data-project="${c.walletconnect ?? ""}"${live && Object.entries(live).map(([name, value]) => html` data-${name}="${value}"`)} data-programs="${JSON.stringify(names)}">
  <div class="say">
    <h1>Miners</h1>
    <p class="lead">What the mine pays today, when it halves next, and what the holders of $ANTS decide. Your browser reads every number from
      Hedera itself.</p>
    <p class="state">${lamp(false)}<span id="mine-state" role="status">${live ? html`The mine opens on ${date(opensAt)}, at midnight UTC.` : "Not live yet. The mine does not exist before the launch."}</span></p>
    <p class="error" id="mine-error" role="alert"></p>
    <noscript><p class="error">The live numbers need JavaScript.</p></noscript>
  </div>

  <section aria-labelledby="today">
    <h2 class="hide" id="today">Today</h2>
    <dl class="tiles">
      ${tile("pot", "The pot of a day", number(first, 2), "$ANTS, for all proofs of the day together")}
      ${tile("reward", "One proof earns", number(first / fullDay, 2), `$ANTS, a thousandth of the pot. With more than ${number(fullDay)} proofs in a day, they share it`)}
      ${tile("proofs", "Proofs today", "0", "The mine is not open yet")}
      ${tile("clock", "Opens in", live ? "…" : "At launch", live ? `on ${date(opensAt)}, at midnight UTC` : "The date comes with it")}
    </dl>
    <figure class="days" id="days" hidden>
      <figcaption>Proofs on each of the last 14 days</figcaption>
      <div class="plot">
        ${drawn(html`<svg viewBox="0 0 700 150" aria-hidden="true"><g></g><path d="M0 130h700"/></svg>`)}
        <svg viewBox="0 0 700 150" role="img" aria-labelledby="days-said"><title id="days-said"></title><g></g></svg>
      </div>
      <p class="small"><span></span><span>Today, so far</span></p>
    </figure>
  </section>

  <section aria-labelledby="halving">
    <h2 id="halving">The halving</h2>
    <p>The pot of a day halves every ${quarterDays} days. Nobody can change that. <strong id="next-halving">${live && `The first halving is on ${date(all[1].starts)}.`}</strong></p>
    ${trail("quarter-trail", "", "")}
    <table class="quarters schedule">
      <thead><tr><th scope="col">Quarter</th><td></td><th scope="col">$ANTS on offer each day</th></tr></thead>
      <tbody>${all.slice(0, QUARTERS.length).map(({ quarter, pot, starts }, i) => html`<tr data-quarter="${quarter}"><th scope="row">${quarter}${starts && html` <span class="small">from ${date(starts)}</span>`}</th><td>${row(QUARTERS[i])}</td><td>${amount(pot)}</td></tr>`)}</tbody>
    </table>
    ${more(
      `All ${all.length} quarters`,
      html`<table class="schedule">
        <thead><tr><th scope="col">Quarter</th>${starts(all) && html`<th scope="col">Starts</th>`}<th scope="col">$ANTS each day</th><th scope="col">On offer by its end</th></tr></thead>
        <tbody>${all.map(({ quarter, pot, starts }) => html`<tr data-quarter="${quarter}"><th scope="row">${quarter}</th>${starts && html`<td>${date(starts)}</td>`}<td>${amount(pot)}</td><td>${percent(1 - 1 / 2 ** quarter)}</td></tr>`)}</tbody>
      </table>`,
    )}
    <h3>How many there are</h3>
    <p id="supply">There can never be more than ${number(maxSupply)} $ANTS. They start at zero, and the mine makes them when a miner claims what
      a proof has earned.</p>
    ${trail("supply-trail", "0", number(maxSupply))}
  </section>

  <section aria-labelledby="account">
    <h2 id="account">Look up an account ${soon(live)}</h2>
    <form id="look-up" novalidate>
      <div class="field">
        <label for="who">A miner’s or holder’s account</label>
        <input type="text" id="who" placeholder="0.0.12345" autocomplete="off" spellcheck="false" aria-describedby="look-up-error">
      </div>
      <p class="error" id="look-up-error" role="alert"></p>
      <button type="submit"${!live && html` disabled`}>Show it</button>
    </form>
    <dl class="facts" id="found" aria-live="polite" hidden></dl>
  </section>

  <section aria-labelledby="votes">
    <h2 id="votes">Vote on new standards ${soon(live)}</h2>
    <p>The mine counts a proof only if a program on this list has checked it. Each new standard, such as a new version of FlashProve, needs
      a new program. Whoever holds $ANTS decides whether it comes onto the list: one $ANTS is one vote.</p>
    <h3>What counts now</h3>
    <ul class="plain-list" id="versions">
      ${["trustless-ai-1.1.1", "hashprove-flashprove2-0.1.0"].map((name) => html`<li><b>FlashProve ${programs[name].flashprove.replace(/^0\.20\.0$/, "2").replace(/\.0$/, "")}</b>, ${programs[name].accept === "both" ? "with a YES or WITHIN LIMITS" : "with a YES"}. The program is called <code>${name}</code>.</li>`)}
    </ul>
    <div id="poll">
      <h3 id="question">No vote is running</h3>
      <p id="about">When the project proposes a new program, its vote stands here for 14 days. <a href="/ants#votes">The rules of a vote</a></p>
      <div class="tally" id="tally" hidden>
        ${["Yes", "No"].map((side) => html`<p data-side="${side.toLowerCase()}"><b>${side}</b><svg viewBox="0 0 300 22" preserveAspectRatio="none" aria-hidden="true"><rect x="1" y="1" width="0" height="20"/></svg><span></span></p>`)}
        <p class="small" id="rule"></p>
      </div>
      <form id="ballot" novalidate hidden>
        <div class="field">
          <label for="amount">How many of your $ANTS vote</label>
          <input type="text" id="amount" inputmode="decimal" placeholder="All of them" autocomplete="off" aria-describedby="ballot-error ballot-note">
        </div>
        <p class="error" id="ballot-error" role="alert"></p>
        <p class="choice"><button type="submit" class="main" value="yes">Vote yes</button> <button type="submit" class="main" value="no">Vote no</button></p>
        <p class="small" id="ballot-note">HashPack asks you twice: first to let the voting contract take these $ANTS, and then to vote. Hedera’s fees for
          both are about 6 cents. The contract keeps them until the vote is over, whichever way you vote. Nobody can take a vote back.</p>
      </form>
      <p id="take-back" hidden>Did you vote in one that is over? <button type="button">Get my $ANTS back</button></p>
      ${doing([
        ["connect", "Connect HashPack", ""],
        ["allow", "Let the contract take your $ANTS", "About 5 cents."],
        ["vote", "Vote", "About 1 cent."],
        ["unlock", "Get your $ANTS back", "About 1 cent."],
      ])}
      <p class="told" id="vote-said" role="status"></p>
    </div>
    <div id="past" hidden>
      <h3>Past votes</h3>
      <ul class="plain-list"></ul>
    </div>
  </section>

  <section aria-labelledby="to-know">
    <h2 id="to-know">To know</h2>
    <p><strong>$ANTS is a reward, not an investment. Nobody promises that it is worth anything.</strong> ${NOT_ANT}</p>
    <p><a href="/ants#earn">How to mine</a>, and <a href="/ants#know">what to know before you do</a>. For each mined proof,
      the project gets $${commission}, paid in HBAR, and ${cut}% of the $ANTS that it earns. Hedera’s fees come on top.</p>
    <p class="small">The numbers come from a public mirror node of Hedera, and are a few seconds old. Whoever runs it could show wrong ones.
      <code>npx hashprove mine status --network mainnet</code> checks the mine itself, and every promise of its code.</p>
  </section>
</div>`,
  });
}

const starts = (all) => all[0].starts;
/** 50%, 75%, 87.5% and so on, as far as three digits say something. */
const percent = (part) => (part > 0.99999 ? "more than 99.999%" : `${Number((part * 100).toFixed(3))}%`);
