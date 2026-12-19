// "Miners": the mine's numbers, the halving and the votes, read from Hedera every few seconds while somebody looks. Nothing here needs a
// wallet, except for a vote.
import { NotEnough } from "./approval.js";
import { kept, openDesk, remember } from "./desk.js";
import { phone } from "./hashpack.js";
import { openMirror } from "./ledger.js";
import { DAY, QUARTER, openMine } from "./mine.js";
import { $, el, short } from "./strip.js";
import { castVote, resume, takeBack, unitsIn } from "./voting.js";

const EVERY = 15; // seconds between two looks at Hedera
const SHOWN = 14; // days in the picture
const MAX = 13_011_983;
const PATIENCE = 10 * 60_000; // a connection that nobody finished: after this long, the page does not start it again

// ------------------------------------------------------------------------------------------------ words and numbers
/** An amount for people: 71,494.41 */
const ants = (units, digits = 2) => (Number(units) / 1e8).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** The same amount to the last digit: 71,494.41208791 */
const exact = (units) => (units / 100_000_000n).toLocaleString("en-US") + `.${String(units % 100_000_000n).padStart(8, "0")}`.replace(/\.?0+$/, "");
const utc = (options) => (seconds) => new Date(seconds * 1000).toLocaleString("en-GB", { ...options, timeZone: "UTC" });
const dayOf = utc({ day: "numeric", month: "long", year: "numeric" });
const dayShort = utc({ day: "numeric", month: "short" });
const timeOf = (seconds) => `${dayOf(seconds)}, ${utc({ hour: "2-digit", minute: "2-digit" })(seconds)} UTC`;
const count = (n, what) => `${n.toLocaleString("en-US")} ${what}${n === 1 ? "" : "s"}`;
/** Days and hours, or a clock that runs on the last day. */
function left(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const [d, h, m] = [s / DAY, (s % DAY) / 3600, (s % 3600) / 60].map(Math.floor);
  return d ? `${d} d ${h} h` : [h, m, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
const VERDICTS = { 2: "with a YES", 4: "with WITHIN LIMITS", 6: "with a YES or WITHIN LIMITS" };
const draw = (tag, attributes, ...children) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, value);
  e.append(...children);
  return e;
};

const root = $("#miners");
if (root?.dataset.mine) {
  const { network, project, token, mine: address, vote, voteId, opens } = root.dataset;
  const opensAt = Number(opens);
  const programs = JSON.parse(root.dataset.programs);
  const mirror = openMirror(network);
  const mine = openMine(mirror, { mine: address, vote, token, opensAt });
  const part = (id) => $(`#${id}`, root);
  const say = (id, text) => part(id).textContent !== text && (part(id).textContent = text); // screen readers hear every change
  const version = (program) => {
    const [name, flashprove = ""] = programs[program] ?? [];
    return { name: name ?? short(program), flashprove: flashprove && `FlashProve ${flashprove.replace(/^0\.20\.0$/, "2").replace(/\.0$/, "")}` };
  };

  let state; // what Hedera said last
  let ahead = 0; // seconds that Hedera's clock is ahead of the one in this device, which may be wrong
  const now = () => Date.now() / 1000 + ahead;
  const startOf = (quarter) => opensAt + (quarter - 1) * QUARTER * DAY;

  // ---------------------------------------------------------------------------------------- the numbers
  function tile(name, what, value, note) {
    const [dt, dd, small] = $(`[data-tile="${name}"]`, root).children;
    for (const [e, text] of [[dt, what], [dd, value], [small, note]]) if (text !== undefined && e.textContent !== text) e.textContent = text;
  }
  /** Moves an ant along its line. `at`: from 0 to 1 */
  function trail(id, at, from, to) {
    const line = part(id);
    const x = Math.round(Math.min(1, Math.max(0, at)) * 600);
    $(".done", line).setAttribute("d", `M0 15h${x}`);
    $("use", line).setAttribute("transform", `translate(${Math.min(587, Math.max(13, x))} 15) rotate(90)`);
    const ends = line.querySelectorAll("span");
    if (from) ends[0].textContent = from;
    if (to) ends[1].textContent = to;
    line.hidden = false;
  }

  /** Everything that moves by itself, once a second. */
  function tick() {
    if (!state) return;
    const time = now();
    const day = Math.floor((time - opensAt) / DAY);
    if (day < 0) tile("clock", "Opens in", left(opensAt - time), `on ${dayOf(opensAt)}, at midnight UTC`);
    else tile("clock", "Today ends in", left(opensAt + (day + 1) * DAY - time), "at midnight UTC. Then you can claim what today’s proofs earned");
    if (day > state.day && !looking) look();

    const quarter = Math.max(0, Math.floor(day / QUARTER)) + 1;
    const next = startOf(quarter + 1);
    say("next-halving", `The next halving is on ${dayOf(next)}, in ${count(Math.ceil((next - time) / DAY), "day")}.`);
    if (day < 0) return;
    trail("quarter-trail", (time - startOf(quarter)) / (QUARTER * DAY), `Quarter ${quarter}, day ${(day % QUARTER) + 1} of ${QUARTER}`, dayOf(next));
  }

  function show() {
    const { day, pot, reward, proofs, minted, versions, votes } = state;
    const open = day >= 0;
    say("mine-state", open ? `The mine is open. This is its day ${day + 1}.` : `The mine opens on ${dayOf(opensAt)}, at midnight UTC. You can open your model before that.`);
    $(".state .lamp", root).classList.toggle("on", open);
    tile("pot", open ? "On offer today" : "On offer on the first day", ants(pot));
    tile("reward", "One proof earns", ants(reward), proofs > 1000 ? `$ANTS so far. ${count(proofs, "proof")} share the pot` : undefined);
    tile("proofs", "Proofs today", proofs.toLocaleString("en-US"), open ? "Each of the first 1,000 earns the same" : undefined);
    for (const tr of root.querySelectorAll("[data-quarter]")) {
      if (open && Number(tr.dataset.quarter) === Math.floor(day / QUARTER) + 1) tr.setAttribute("aria-current", "true");
      else tr.removeAttribute("aria-current");
    }
    const part = Number(minted) / 1e8 / MAX;
    const share = part && part < 0.0001 ? "less than 0.01%" : `${(part * 100).toFixed(2)}%`;
    if (minted) say("supply", `There are ${ants(minted)} $ANTS now, which is ${share} of all that can ever be. The mine makes them when a miner claims what a proof has earned.`);
    if (minted) trail("supply-trail", part);
    showVersions(versions);
    showVote(votes);
    tick();
  }

  // ---------------------------------------------------------------------------------------- the last 14 days
  const proofsOn = new Map(); // day => how many proofs it had. A day that is over does not change any more
  async function showDays() {
    const { day, proofs } = state;
    if (day < 0) return;
    const days = Array.from({ length: SHOWN }, (_, i) => day - SHOWN + 1 + i);
    const unknown = days.filter((d) => d >= 0 && d < day && !proofsOn.has(d));
    (await mine.proofsOn(unknown)).forEach((n, i) => proofsOn.set(unknown[i], n));
    const numbers = days.map((d) => (d === day ? proofs : (proofsOn.get(d) ?? null))); // null: the mine was not open yet
    const most = Math.max(1, ...numbers);
    const [bars, words] = [[], []]; // the words lie above the picture: its charcoal would smudge them
    numbers.forEach((n, i) => {
      if (n === null) return;
      const height = n && Math.max(3, Math.round((n / most) * 100));
      bars.push(draw("rect", { x: i * 50 + 9, y: 130 - height, width: 32, height, ...(days[i] === day && { class: "now" }) }));
      const tall = n === most && numbers.indexOf(n) === i;
      if (n && (tall || days[i] === day)) words.push(draw("text", { x: i * 50 + 25, y: 122 - height, "text-anchor": "middle" }, n.toLocaleString("en-US")));
      words.push(draw("rect", { x: i * 50, y: 0, width: 50, height: 150, class: "room" }, draw("title", {}, `${dayShort(opensAt + days[i] * DAY)}: ${count(n, "proof")}`)));
    });
    const box = part("days");
    box.querySelectorAll("g").forEach((g, i) => g.replaceChildren(...[bars, words][i]));
    $("title", box).textContent = numbers.map((n, i) => n !== null && `${dayShort(opensAt + days[i] * DAY)}: ${n}`).filter(Boolean).join(", ");
    $("p span", box).textContent = dayShort(opensAt + days[0] * DAY);
    box.hidden = false;
  }

  // ---------------------------------------------------------------------------------------- looking at Hedera
  let looking = false;
  async function look() {
    looking = true;
    try {
      state = await mine.state();
      ahead = state.now - Date.now() / 1000;
      show();
      say("mine-error", "");
      await showDays();
    } catch (e) {
      say("mine-error", `${e.message}${state ? ` These numbers are from ${timeOf(state.now)}.` : ""}`);
    }
    looking = false;
  }
  const visible = () => document.visibilityState === "visible";
  setInterval(() => visible() && !looking && look(), EVERY * 1000);
  setInterval(() => visible() && tick(), 1000);
  document.addEventListener("visibilitychange", () => visible() && !looking && look());

  // ---------------------------------------------------------------------------------------- one account
  part("look-up").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = part("who").value.trim();
    const problem = /^0\.0\.\d{1,10}$/.test(id) ? "" : "An account looks like 0.0.12345. HashPack shows yours at the top.";
    say("look-up-error", problem);
    if (problem) return;
    const button = $("button", part("look-up"));
    button.disabled = true;
    try {
      const votes = (state?.votes ?? []).map((v) => v.id);
      const { holds, ready, shares, locked } = await mine.accountOf(id, votes);
      const kept = locked.reduce((sum, units) => sum + units, 0n);
      const rows = [
        ["Holds", `${exact(holds)} $ANTS`],
        ["Ready to claim", `${exact(ready)} $ANTS${ready ? ". Its miner gets them with: npx hashprove mine claim" : ""}`],
        ["Proofs today", shares ? `${shares.toLocaleString("en-US")}. What they earn can be claimed after midnight UTC` : "0"],
        ...(kept ? [["In votes", `${exact(kept)} $ANTS`]] : []),
      ];
      part("found").replaceChildren(...rows.map(([dt, dd]) => el("div", {}, el("dt", { textContent: dt }), el("dd", { textContent: dd }))));
      part("found").hidden = false;
    } catch (e) {
      say("look-up-error", e.message);
    }
    button.disabled = false;
  });

  // ---------------------------------------------------------------------------------------- the votes
  const about = ({ program, verdicts }) => {
    const { name, flashprove } = version(program);
    return [el("b", { textContent: flashprove || "A program that this page does not know" }), `, ${VERDICTS[verdicts]}. The program is called `, el("code", { textContent: name }), "."];
  };
  function showVersions(versions) {
    part("versions").replaceChildren(...versions.map((v) => el("li", {}, ...about(v), ...(v.from > now() ? [` It counts from ${dayOf(v.from)}.`] : []))));
  }

  let running = null; // the vote that takes votes now
  let busy = false;
  function showVote(votes) {
    const last = votes.at(-1);
    const time = now();
    running = last && time < last.endsAt ? last : null;
    const waits = last && !running && !last.closed;
    const asked = running ?? (waits ? last : null);
    part("tally").hidden = !asked;
    part("ballot").hidden = !running;
    part("take-back").hidden = !votes.some((v) => time >= v.endsAt && v.yes + v.no);
    const past = votes.filter((v) => v.closed);
    part("past").hidden = !past.length;
    $("ul", part("past")).replaceChildren(
      ...past.toReversed().map((v) => {
        const { name, flashprove } = version(v.program);
        return el("li", {}, el("b", { textContent: v.passed ? "Accepted" : "Rejected" }), `: ${flashprove || "a program"} (`, el("code", { textContent: name }), `), on ${dayOf(v.endsAt)}. ${ants(v.yes)} $ANTS said yes, and ${ants(v.no)} said no.`);
      }),
    );
    if (!asked) return;

    const { name, flashprove } = version(asked.program);
    const another = state.versions.some((v) => version(v.program).flashprove === flashprove) ? `another program for ${flashprove || "FlashProve"}` : "";
    say("question", `Should the mine count proofs from ${another || flashprove || "a new program"}?`);
    const source = /^https:\/\/\S+$/.test(asked.about) ? el("a", { href: asked.about, target: "_blank", rel: "noopener noreferrer", textContent: asked.about }) : asked.about;
    part("about").replaceChildren("The program is called ", el("code", { textContent: name }), `, and would count ${VERDICTS[asked.verdicts]}. Its source, its build and its audits: `, source);
    const most = [asked.yes, asked.no].reduce((a, b) => (a > b ? a : b)) || 1n;
    for (const side of ["yes", "no"]) {
      const row = $(`[data-side="${side}"]`, root);
      $("rect", row).setAttribute("width", Math.round((Number(asked[side]) / Number(most)) * 298));
      $("span", row).textContent = `${ants(asked[side])} $ANTS`;
    }
    const needed = (state.minted + 9n) / 10n;
    say("rule", `It is accepted if more say yes than no, and if the yes votes are at least a tenth of all $ANTS: ${ants(needed)} now. ${
      running ? `You can vote yes until ${timeOf(asked.yesUntil)}, and no until ${timeOf(asked.endsAt)}.` : `The vote was over on ${timeOf(asked.endsAt)}. The contract counts it when somebody claims, or with: npx hashprove mine close`
    }`);
    const yes = $('[value="yes"]', part("ballot"));
    yes.disabled = busy || time >= asked.yesUntil;
    $('[value="no"]', part("ballot")).disabled = busy;
  }

  // ---------------------------------------------------------------------------------------- voting with HashPack
  let stop; // ends what is under way
  const note = (what) => remember({ ballot: what && { network, at: Date.now(), ...what } });
  let ballot; // { vote, yes, units }: what somebody is voting. Undefined: they want their $ANTS back
  const desk = openDesk(part("poll"), {
    project,
    network,
    asks: {
      allow: (where) => `Approve ${where} that the voting contract, ${voteId}, can take ${exact(ballot.units)} $ANTS. After that comes one more approval, for the vote.`,
      vote: (where) => `Approve your vote ${where}. You have three minutes.`,
      unlock: (where) => `Approve ${where} that you get your $ANTS back. You have three minutes.`,
    },
    connecting: () => note({ kind: "connect", ballot: ballot && { ...ballot, units: ballot.units && String(ballot.units) } }),
  });

  function work(on) {
    busy = on;
    for (const e of part("ballot").elements) e.disabled = on;
    $("button", part("take-back")).disabled = on;
    if (!on) desk.close();
    if (state) showVote(state.votes);
  }
  /** @param before what was under way when the page was loaded again */
  async function go(before) {
    stop = new AbortController();
    const { signal } = stop;
    desk.use("connect", ...(ballot ? ["allow", "vote"] : ["unlock"]));
    say("vote-said", "");
    work(true);
    try {
      let units = ballot?.units;
      let open = true;
      if (before) {
        desk.step(before.kind);
        desk.ask("Looking on Hedera for what you approved. If you have not approved it yet, do it in HashPack now.", { app: phone && "https://link.hashpack.app" });
        open = await resume({ mirror, pending: before, signal });
      }
      if (open) {
        const account = await desk.connect(signal);
        signal.throwIfAborted();
        desk.step("connect", `Your account is ${account}.`);
        desk.ask("One moment.");
        desk.step(ballot ? "allow" : "unlock");
        const common = { network, mirror, mine, token, contract: { address: vote, id: voteId }, wallet: desk.wallet, account, note, tell: desk.tell, signal };
        if (ballot) await castVote({ ...common, ballot, said: (known) => ({ units } = ballot = known) });
        else units = await takeBack({ ...common, ended: state.votes.filter((v) => now() >= v.endsAt).map((v) => v.id) });
      }
      signal.throwIfAborted();
      note(undefined);
      const of = state.votes.find((v) => v.id === ballot?.vote);
      const amount = units ? `${exact(units)} $ANTS` : "your $ANTS";
      work(false);
      say("vote-said", ballot ? `Your vote counts: ${ballot.yes ? "yes" : "no"}, with ${amount}. You can get them back here after ${timeOf(of.endsAt)}.` : `You have ${amount} back.`);
      look();
    } catch (e) {
      if (signal.aborted) return;
      if (!e.unclear) note(undefined);
      if (e.silent || e.gone) desk.leave(); // HashPack may have forgotten this page, or the account is gone: the next try connects again
      work(false);
      if (e instanceof NotEnough) return desk.step("connect"), desk.short(e);
      say("vote-said", `${String(e.message ?? e).replace(/[.\s]*$/, "")}. ${ballot ? "You have not voted." : "Nothing has changed."}`);
    }
  }

  part("ballot").addEventListener("submit", (e) => {
    e.preventDefault();
    const typed = part("amount").value.trim();
    const units = typed ? unitsIn(typed) : null;
    const problem = !running ? "This vote is over." : typed && !units ? "Type a number such as 100 or 71.5, or leave it empty for all." : !project ? "Voting on this website starts later." : "";
    say("ballot-error", problem);
    if (problem) return part("amount").focus();
    ballot = { vote: running.id, yes: e.submitter?.value !== "no", units };
    go();
  });
  $("button", part("take-back")).addEventListener("click", () => {
    ballot = undefined;
    go();
  });
  const end = () => {
    stop?.abort();
    note(undefined);
  };
  desk.on({
    stop() {
      end();
      desk.leave(); // and HashPack forgets what it was about to ask
      work(false);
    },
    async leave() {
      end();
      await desk.leave();
      go();
    },
  });

  look().then(() => {
    const before = kept().ballot;
    if (!before || before.network !== network || !state) return;
    const old = before.kind === "connect" && Date.now() - before.at > PATIENCE;
    if (old) return note(undefined);
    const was = before.kind === "connect" ? before.ballot : before.kind === "unlock" ? undefined : before;
    ballot = was && { vote: was.vote, yes: was.yes, units: was.units ? BigInt(was.units) : null };
    go(before.kind === "connect" ? undefined : before);
  });
}
