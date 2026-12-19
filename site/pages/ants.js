import { html, raw } from "../html.js";
import { NOT_ANT, NOT_ANT_SHORT, copyable, drawn, lamp, layout, more, onHashScan, soon } from "./parts.js";

export const number = (n, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** What is on offer each day, by quarter: half of everything in the first quarter, a quarter in the second, and so on. */
export const potOf = ({ maxSupply, quarterDays }, quarter) => maxSupply / 2 ** quarter / quarterDays;

/** The commands for miners and holders, with what they do, in the words of `hashprove help`. The others are the project's own job. */
export const mineCommands = (help) =>
  help
    .split("\n")
    .map((line) => /^ {2}(mine \S.*\S) {2,}(\S.*)$/.exec(line)?.slice(1))
    .filter((found) => found && !/^mine (launch|collect|propose|drop)\b/.test(found[0]))
    .map(([command, what]) => [command.replace(/ +/g, " "), what]);

/** The ant from the token's picture, without the coin, as a drawing that other pictures can use. */
export function antIn(logo) {
  const inside = logo.slice(logo.indexOf(">", logo.indexOf("<circle")) + 1, logo.lastIndexOf("</svg>"));
  return raw(`<symbol id="ant" viewBox="4 2 56 60">${inside.replaceAll('stroke="#000"', 'stroke="currentColor"')}</symbol>`);
}

/** The first quarters, with the ants for each. An ant always stands for the same number of $ANTS. */
export const QUARTERS = [16, 8, 4, 2, 1];
const STEP = 30;
export const row = (count) => html`<svg class="row-of-ants" viewBox="0 0 ${QUARTERS[0] * STEP} 28" aria-hidden="true"><path d="M0 14h${count * STEP}"/>${Array.from(
  { length: count },
  (_, i) => html`<use href="#ant" x="${-13}" y="${-14}" width="26" height="28" transform="translate(${(i + 0.5) * STEP} 14) rotate(90)"/>`,
)}</svg>`;

/** Every rule here is one of ../../docs/ANTS.md, which says what the two contracts do. */
export function ants(c, { assets, logo, help }) {
  const { token, contract, maxSupply, quarterDays, fullDay, commission, cut } = c.ants;
  const first = potOf(c.ants, 1);
  return layout(c, {
    path: "/ants",
    title: `$ANTS${c.ants.token ? ` (${c.ants.token})` : ""}, the reward token of HashProve`,
    description: `$ANTS rewards people who run AI models and prove their replies in public. ${NOT_ANT_SHORT}`,
    assets,
    body: html`<svg class="hide" aria-hidden="true">${antIn(logo)}</svg>
<div class="wide page">
  <div class="say">
    ${drawn(html`<svg class="ant" viewBox="0 0 56 60" aria-hidden="true"><use href="#ant" width="56" height="60"/></svg>`)}
    <h1>$ANTS</h1>
    <p class="lead">A reward for people who run AI models and prove their replies in public.</p>
    <p class="state">${lamp(token)}<span>${token ? html`Live on Hedera’s main network, as ${onHashScan("token", token)}.` : "Not live yet. The token does not exist before the launch."}</span></p>
    <p><strong>$ANTS is a reward, not an investment. Nobody promises that it is worth anything.</strong> You never need it to check a
      proof or to seal a text.</p>
    <p><strong>${NOT_ANT}</strong></p>
    <p><a class="button go" href="/miners">See the mine live</a></p>
  </div>
  <div>
    <section aria-labelledby="rules">
      <h2 id="rules">The rules</h2>
      <dl class="facts">
        <div><dt>Where it starts</dt><dd>At zero. Nobody gets any in advance, and that includes the project. Only a contract can make new $ANTS, and only for proofs that pass there. We call it the mine${contract && html`: ${onHashScan("contract", contract)}`}.</dd></div>
        <div><dt>The maximum</dt><dd>${number(maxSupply)}. What a day does not pay out is never made, so there may always be far fewer.</dd></div>
        <div><dt>The pot of a day</dt><dd>In the first quarter, ${number(first, 2)} $ANTS are on offer each day. A quarter has ${quarterDays} days, and each one has half the pot of the one before.</dd></div>
        <div><dt>Equal shares</dt><dd>All proofs of a day (UTC) earn the same. Up to ${number(fullDay)} proofs, each earns a thousandth of the pot, which is ${number(first / fullDay, 2)} $ANTS in the first quarter. With more proofs, they share the pot equally.</dd></div>
        <div><dt>What counts</dt><dd>A YES from FlashProve 0.16, and a YES or WITHIN LIMITS from FlashProve 2. Each proof counts once, whoever sends it. Sealed texts and private seals earn nothing.</dd></div>
        <div><dt>Who is paid</dt><dd>The account that is named when a model is opened. All proofs of that model pay it. It can change only if the project drops every program that the model was proven with. Then the next proof names it anew, and what you earned before stays yours.</dd></div>
        <div><dt>What it costs</dt><dd><b>$${commission} for each mined proof, paid in HBAR, and ${cut}% of the $ANTS that it earns. That is how the project earns.</b> Opening and claiming cost nothing more. Hedera’s fees come on top: about $0.05 to open, $0.03 to mine and less than $0.01 to claim, and $0.06 once if your account has to allow the token first.</dd></div>
        <div><dt>What nobody can change</dt><dd>The maximum, the pots, the commissions, the account that gets them, and the account that can propose new programs. Nobody can stop the mine, and nobody can freeze or take back a token.</dd></div>
        <div><dt>What is public</dt><dd>The whole proof, for good. It shows which model you run. With FlashProve 0.16, it also gives away how long the prompt and the reply are.</dd></div>
      </dl>
    </section>
    <section aria-labelledby="halving">
      <h2 id="halving">Half as much, every quarter</h2>
      <p>The first quarter offers half of the maximum, the second one half of the rest, and so on. After about eight years nothing is left
        to share, and the mine takes no more proofs.</p>
      <table class="quarters">
        <thead><tr><th scope="col">Quarter</th><td></td><th scope="col">$ANTS on offer each day</th></tr></thead>
        <tbody>${QUARTERS.map((count, i) => html`<tr><th scope="row">${i + 1}</th><td>${row(count)}</td><td>${number(potOf(c.ants, i + 1), 2)}</td></tr>`)}</tbody>
      </table>
    </section>
    <section aria-labelledby="earn">
      <h2 id="earn">How to earn it ${soon(c.npm && contract)}</h2>
      <p>You need a model and a proof for one of its replies. <a href="/#start">This is how you make a proof</a>. Then it takes four
        commands.</p>
      <ol class="list">
        <li><b>Make an account</b>, once. The command says how to pay HBAR in. One dollar is enough for about 32 proofs.</li>
        <li><b>Open your model</b>, once, with any proof of it. This names the account that its proofs pay. You can do it before the
          first day.</li>
        <li><b>Mine a proof</b>, and each further one.</li>
        <li><b>Claim</b> what you have earned, from the next midnight UTC on.</li>
      </ol>
      ${copyable("mining", "One command for each step", ["account", "mine open bundle.bin --public", "mine proof bundle.bin --public", "mine claim"].map((command) => `npx hashprove ${command} --network mainnet`).join("\n"), { ready: c.npm && contract })}
      <p><strong>Open your model before anybody else sees a proof of it.</strong> A proof does not say whose it is, so whoever is the first to
        show one to the mine decides who is paid. Even a call that fails shows its proof to everybody.</p>
      ${more(
        "All commands for $ANTS",
        html`<dl class="facts commands">${mineCommands(help).map(([command, what]) => html`<div><dt><code>hashprove ${command}</code></dt><dd>${what[0].toUpperCase() + what.slice(1)}.</dd></div>`)}</dl>`,
      )}
    </section>
    <section aria-labelledby="votes">
      <h2 id="votes">New versions need a vote</h2>
      <p>Each version of FlashProve needs its own checking program. The list of these programs is the only thing that can change.</p>
      <ol class="list">
        <li>The project proposes a program, with a link to its source, its build and its audits. Nobody else can.</li>
        <li>Everybody who holds $ANTS can vote with them, and one of them is one vote. You can vote yes for 12 days and no for 14. So
          nobody wins with a late yes that the others do not see coming.</li>
        <li>The contract keeps these $ANTS until the vote is over. Then you get them back, whichever way you voted.</li>
        <li>The program is accepted if more say yes than no, and if the yes votes are at least a tenth of all $ANTS. It counts from 77 days
          after that.</li>
      </ol>
      <p>To drop a broken program, the project needs no vote. It can never drop the last one that counts. What its proofs have earned stays.</p>
      <p><a href="/miners#votes">See the votes, and vote with HashPack</a></p>
    </section>
    <section aria-labelledby="picture">
      <h2 id="picture">Its picture</h2>
      <p class="coin"><img src="${assets.logo}" alt="A black ant on an orange coin" width="72" height="72">
        The token carries this picture. It is the only thing in colour on this website, so that you know it again.</p>
    </section>
    <section aria-labelledby="know">
      <h2 id="know">What to know before you mine</h2>
      <ul class="plain-list">
        ${c.audit ? "" : html`<li><strong>Nobody outside the project has audited the two contracts.</strong> We reviewed and tested them ourselves.</li>`}
        <li><strong>Nobody can repair them or stop them,</strong> also if there is a flaw in them. That includes us.</li>
        <li>The mine cannot tell a useful reply from a useless one, or how much work a proof was. A proof about hundreds of replies earns the
          same as a proof about one.</li>
        <li>It cannot tell when a proof was made. Proofs from before the launch count too.</li>
        <li>Checking proofs earns nothing. A contract cannot see whether somebody really checked one.</li>
        <li>A flaw in a checking program is a flaw in the mine. Whoever can make false proofs earns $ANTS with them until the project drops
          the program. If it is the only one that counts, nobody can drop it.</li>
        <li>All programs rest on Succinct’s SP1. A flaw in SP1 would be in all of them, and no vote could repair it. There is
          <a href="/#known-limits">an open question about SP1</a>.</li>
        <li>The project can get its way if nobody votes against it. With a tenth of all $ANTS, it can accept its own program, drop all others,
          and then mine alone if nobody else can use that program. That takes at least 13 weeks. At the start, a few people will hold
          most $ANTS, and the project may be one of them.</li>
        <li>The account that proposes programs can be lost or stolen. A thief could drop all programs but one.</li>
        <li>Hedera plans a rent for contracts. The first 5 HBAR of the commissions stay in the mine for it, and nobody knows yet how long
          that will last.</li>
        <li>If the project disappears, mining and claiming go on. They need nobody from the project.</li>
      </ul>
    </section>
  </div>
</div>`,
  });
}
