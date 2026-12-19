// "Seal a text with HashPack". The text stays in this browser. Only its fingerprint goes to Hedera, in a transaction that the
// visitor's own wallet signs and pays. Nobody has to take the wallet's word: at the end, the checker looks at Hedera itself.
import { inspect, runText, warmUp } from "./checker.js";
import { kept, openDesk, remember } from "./desk.js";
import { phone } from "./hashpack.js";
import { openMirror } from "./ledger.js";
import { NotEnough, resume, seal } from "./sealing.js";
import { $, Line } from "./strip.js";
import { hexOf, leafOf, newSalt, problemWith, receiptOf, unhex } from "./texts.js";
import { showSeal } from "./words.js";

const HINT = "Every letter changes the fingerprint.";
const PATIENCE = 10 * 60_000; // a connection that nobody finished: after this long, the page does not start it again

const root = $("#sealing");
if (root) {
  const { project } = root.dataset;
  const line = new Line(root, { idle: "Not sealed yet", checking: "Sealing", passed: "Sealed", failed: "Not sealed", "no-verdict": "Not sealed" });
  const form = $("form", root);
  const box = $("textarea", form);
  const button = $("button", form);
  const error = $(".error", form);
  const keep = $(".keep", root);
  const link = $("a", keep);

  // ---------------------------------------------------------------------------------------- what this browser keeps
  /** A seal that is under way, or a receipt that nobody has saved yet. */
  const pending = (what) => remember({ pending: what && { text: box.value, salt: hexOf(salt), network, at: Date.now(), ...what } });
  let left = kept().pending;
  if (left?.kind === "connect" && Date.now() - left.at > PATIENCE) remember({ pending: (left = undefined) });
  const network = left?.network ?? (new URLSearchParams(location.search).get("network") === "testnet" ? "testnet" : "mainnet");
  const notes = {
    log: (account) => kept()[`log of ${account} on ${network}`],
    setLog: (account, topic) => remember({ [`log of ${account} on ${network}`]: topic }),
    pending,
  };

  let salt = newSalt();
  let turn = 0;
  let stop; // ends the seal that is under way
  const mirror = openMirror(network);
  const desk = openDesk(root, {
    project,
    network,
    asks: {
      log: (where) => `Approve the new log ${where}. Only you can write to it. After that comes one more approval, for the seal.`,
      seal: (where) => `Approve the seal ${where}. You have three minutes.`,
    },
    connecting: () => pending({ kind: "connect" }),
  });
  $("#tries", root).hidden = network === "mainnet";

  /** Shows the fingerprint of what stands in the box now. */
  async function draw() {
    const mine = ++turn;
    const leaf = box.value ? await leafOf(salt, box.value) : null;
    if (mine === turn) line.hash("model", leaf, { label: "The fingerprint of your text", ...(!leaf && { text: "Nothing typed yet" }) });
  }
  function complain(problem = "") {
    error.textContent = problem;
    if (!problem) return box.removeAttribute("aria-invalid");
    box.setAttribute("aria-invalid", "true");
    box.focus();
  }

  function busy(on) {
    button.disabled = box.readOnly = on;
    if (on) line.show("checking", "Your text stays here. Only its fingerprint goes to Hedera.");
    else desk.close();
  }

  // ---------------------------------------------------------------------------------------- the receipt
  // Without its receipt, a seal is worth nothing. So this browser keeps it until it is saved, and the page asks before it is lost.
  let unsaved = false;
  const stay = (e) => {
    e.preventDefault();
    e.returnValue = true; // what older browsers want
  };
  function holdOn(on) {
    unsaved = on;
    (on ? addEventListener : removeEventListener)("beforeunload", stay);
  }
  function offer(bytes) {
    URL.revokeObjectURL(link.href);
    link.href = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
    link.download = `hashprove-seal-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.json`;
    keep.hidden = false;
    holdOn(true);
  }
  /** Waits until the public ledger shows the seal. Hedera has it at once, but the servers that show it take a few seconds. */
  async function lookUp(bytes) {
    for (const end = Date.now() + 45_000; ; await new Promise((done) => setTimeout(done, 2_000))) {
      const answer = await runText(bytes);
      if (answer.result !== "no-verdict" || Date.now() > end) return answer;
    }
  }
  /** Gives out the receipt, and checks it like any other. */
  async function finish(receipt) {
    const bytes = new TextEncoder().encode(receipt);
    pending({ receipt });
    offer(bytes);
    desk.close();
    button.hidden = true;
    box.readOnly = true;
    line.show("checking", "HashPack is done. Now your browser looks at Hedera itself.");
    $(".strip", root).scrollIntoView({ block: "nearest" });
    const answer = await lookUp(bytes);
    if (answer.result === "passed") {
      const { root: hash } = (await inspect(bytes)).text;
      line.hash("model", hash, { label: "What your receipt leads to" });
      line.hash("claim", hash);
      showSeal(line, answer, `Keep the receipt.`);
    } else if (answer.result === "failed") {
      line.show("failed", "What stands on Hedera does not lead to your text. Nobody can check this receipt, so do not use it.");
    } else {
      line.show("no-verdict", `The seal is made, but your browser could not see it on Hedera: ${answer.reason}. Keep the receipt, and check it in a minute.`, [], "Not confirmed yet");
    }
  }

  // ---------------------------------------------------------------------------------------- from the button to the receipt
  /** @param before a seal that was under way when the page was loaded again */
  async function go(before) {
    stop = new AbortController();
    const { signal } = stop;
    busy(true);
    try {
      let place;
      if (before) {
        desk.step(before.kind);
        desk.ask("Looking on Hedera for what you approved. If you have not approved it yet, do it in HashPack now.", { app: phone && "https://link.hashpack.app" });
        place = await resume({ mirror, pending: before, notes, signal });
      }
      if (!place) {
        const account = await desk.connect(signal);
        signal.throwIfAborted();
        desk.step("connect", `Your account is ${account}.`);
        desk.ask("One moment.");
        desk.step("log");
        place = await seal({ network, mirror, wallet: desk.wallet, account, leaf: await leafOf(salt, box.value), notes, tell: desk.tell, signal });
      }
      signal.throwIfAborted();
      await finish(receiptOf(box.value, salt, place));
    } catch (e) {
      if (signal.aborted) return;
      refuse(e);
    }
  }
  function refuse(e) {
    if (!e.unclear) pending(undefined);
    if (e.silent || e.gone) desk.leave(); // HashPack may have forgotten this page, or the account is gone: the next try connects again
    const words = `${String(e.message ?? e).replace(/[.\s]*$/, "")}.`;
    line.show("no-verdict", e.unclear ? words : `${words} Nothing was sealed, and your text never left this page.`);
    button.disabled = box.readOnly = false;
    if (e instanceof NotEnough) return desk.short(e);
    desk.close();
    $(".strip", root).scrollIntoView({ block: "nearest" });
  }

  box.addEventListener("input", () => {
    complain();
    if (root.dataset.state !== "idle") line.show("idle", HINT);
    draw();
  });
  box.addEventListener("focus", warmUp, { once: true });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const problem = problemWith(box.value) ?? (project ? undefined : "Sealing on this website starts at launch. Your text never left this page.");
    complain(problem);
    if (problem) return;
    go();
  });
  desk.on({
    stop() {
      stop?.abort();
      pending(undefined);
      desk.leave(); // and HashPack forgets what it was about to ask
      busy(false);
      line.show("idle", HINT);
    },
    async leave() {
      stop?.abort();
      pending(undefined);
      await desk.leave();
      go();
    },
  });
  link.addEventListener("click", () => {
    holdOn(false);
    pending(undefined);
  });
  $("button", keep).addEventListener("click", () => {
    if (unsaved && !confirm("You have not downloaded the receipt yet. Without it, nobody can check the seal. Go on without it?")) return;
    keep.hidden = true;
    holdOn(false);
    pending(undefined);
    salt = newSalt();
    box.value = "";
    button.hidden = button.disabled = box.readOnly = false;
    line.hash("claim", null, { text: "Nothing there yet" });
    line.show("idle", HINT);
    draw();
    box.focus();
  });

  if (left) {
    box.value = left.text;
    salt = unhex(left.salt);
    if (left.receipt) finish(left.receipt);
    else go(left.kind === "connect" ? undefined : left);
  }
  draw(); // browsers bring back what was typed before a reload
}
