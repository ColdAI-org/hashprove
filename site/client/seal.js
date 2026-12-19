// "Seal a text with HashPack". The text stays in this browser. Only its fingerprint goes to Hedera, in a transaction that the
// visitor's own wallet signs and pays. Nobody has to take the wallet's word: at the end, the checker looks at Hedera itself.
import { inspect, runText, warmUp } from "./checker.js";
import { appLink, installed, pair, phone, showWindow } from "./hashpack.js";
import { openMirror } from "./ledger.js";
import { NotEnough, resume, seal } from "./sealing.js";
import { $, Line } from "./strip.js";
import { hexOf, leafOf, newSalt, problemWith, receiptOf, unhex } from "./texts.js";
import { showSeal } from "./words.js";

const HINT = "Every letter changes the fingerprint.";
const PLACE = "HashProve"; // where this browser keeps what the privacy page lists, if it keeps anything
const PATIENCE = 10 * 60_000; // a connection that nobody finished: after this long, the page does not start it again

const root = $("#sealing");
if (root) {
  const { project } = root.dataset;
  const line = new Line(root, { idle: "Not sealed yet", checking: "Sealing", passed: "Sealed", failed: "Not sealed", "no-verdict": "Not sealed" });
  const form = $("form", root);
  const box = $("textarea", form);
  const button = $("button", form);
  const error = $(".error", form);
  const steps = $(".doing", root);
  const keep = $(".keep", root);
  const link = $("a", keep);
  const part = (name) => $(`#ask-${name}`, root);

  // ---------------------------------------------------------------------------------------- what this browser keeps
  const kept = () => {
    try {
      return JSON.parse(localStorage.getItem(PLACE)) ?? {};
    } catch {
      return {};
    }
  };
  const remember = (change) => {
    try {
      localStorage.setItem(PLACE, JSON.stringify({ ...kept(), ...change }));
    } catch {} // a private window may refuse. Then everything still works, as long as the page stays open
  };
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
  let wallet;
  let way = kept().way; // how HashPack is connected: "window" (in this browser), "code" (a phone, from a computer) or "app" (on this phone)
  const mirror = openMirror(network);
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

  // ---------------------------------------------------------------------------------------- the steps, and what to do now
  /** Marks a step. What comes before it is done. */
  function step(name, said) {
    steps.hidden = false;
    let state = "done";
    for (const li of steps.querySelectorAll("[data-step]")) {
      if (li.dataset.step === name) state = "now";
      li.dataset.state = state;
      if (state === "now") state = "next";
      if (state === "done" || li.dataset.step !== name) li.removeAttribute("aria-current");
      else li.setAttribute("aria-current", "step");
    }
    if (said) $(`[data-step="${name}"] span`, steps).textContent = said;
  }
  /** Says what to do now, with the buttons that help. `code`: what another device has to scan. `app`: the link that opens HashPack here. */
  function ask(words, { code, app, again, other, fund } = {}) {
    part("say").textContent = words;
    part("code").hidden = part("copy").hidden = !code;
    if (code) {
      part("pairing").textContent = code;
      wallet.drawInto($("svg", part("code")), code);
    }
    part("app").hidden = !app;
    if (app) part("app").href = app;
    part("window").hidden = !again;
    part("window").onclick = again;
    part("phone").hidden = !other;
    part("phone").onclick = other;
    part("fund").hidden = !fund;
    if (fund) part("fund").href = fund;
    part("leave").hidden = !wallet?.accounts().length;
    steps.scrollIntoView({ block: "nearest" });
  }
  function busy(on) {
    button.disabled = box.readOnly = on;
    if (on) line.show("checking", "Your text stays here. Only its fingerprint goes to Hedera.");
    else steps.hidden = true;
  }

  // ---------------------------------------------------------------------------------------- the wallet
  async function open() {
    const { draw, openWallet } = await import(WALLET); // the build puts the address here
    const opened = await openWallet({ project, network, url: location.origin });
    const drawInto = (svg, text) => {
      const { size, path } = draw(text);
      svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
      $("path", svg).setAttribute("d", path);
    };
    return { ...opened, drawInto };
  }

  async function connect(signal) {
    step("connect", "");
    ask("One moment.");
    pending({ kind: "connect" });
    wallet ??= await open();
    const here = await installed();
    if (way === "window" && !here) await wallet.leave(); // the extension is gone
    if (wallet.accounts().length) return wallet.accounts()[0];
    const accounts = await wallet.connect((code) => {
      if (signal.aborted) return;
      const byPhone = () => {
        way = "code";
        ask("Open HashPack on your phone, and scan this code with it. Then pick your account, and approve.", { code });
      };
      if (phone) {
        way = "app";
        ask("Open HashPack, pick your account, and approve. Then come back to this page.", { app: appLink({ uri: code }) });
      } else if (here) {
        way = "window";
        pair(code);
        ask("HashPack opens a window. Pick your account there, and approve.", { again: () => pair(code), other: byPhone });
      } else byPhone();
    });
    remember({ way });
    return accounts[0];
  }

  const WHERE = { window: "in the HashPack window", code: "in HashPack on your phone", app: "in HashPack, and then come back to this page" };
  const ASKS = {
    log: (where) => `Approve the new log ${where}. Only you can write to it. After that comes one more approval, for the seal.`,
    seal: (where) => `Approve the seal ${where}. You have three minutes.`,
  };
  /** Called before HashPack asks for something, and again with the `request` as soon as HashPack can show it. */
  function tell(kind, request) {
    step(kind);
    if (way === "window" && request) showWindow();
    ask(ASKS[kind](WHERE[way] ?? "in HashPack"), {
      app: way === "app" && request && appLink({ requestId: request.request, sessionTopic: request.topic }),
      again: way === "window" && request && showWindow,
    });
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
    steps.hidden = button.hidden = true;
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
        step(before.kind);
        ask("Looking on Hedera for what you approved. If you have not approved it yet, do it in HashPack now.", { app: phone && "https://link.hashpack.app" });
        place = await resume({ mirror, pending: before, notes, signal });
      }
      if (!place) {
        const account = await connect(signal);
        signal.throwIfAborted();
        $(`[data-step="connect"] span`, steps).textContent = `Your account is ${account}.`;
        ask("One moment.");
        step("log");
        place = await seal({ network, mirror, wallet, account, leaf: await leafOf(salt, box.value), notes, tell, signal });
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
    if (e.silent || e.gone) wallet?.leave(); // HashPack may have forgotten this page, or the account is gone: the next try connects again
    const words = `${String(e.message ?? e).replace(/[.\s]*$/, "")}.`;
    line.show("no-verdict", e.unclear ? words : `${words} Nothing was sealed, and your text never left this page.`);
    button.disabled = box.readOnly = false;
    if (!(e instanceof NotEnough)) {
      steps.hidden = true;
      return $(".strip", root).scrollIntoView({ block: "nearest" });
    }
    const card = network === "mainnet" ? `/fund#${e.account}` : "https://portal.hedera.com/faucet";
    ask(`${words} You need about ${Math.ceil(e.dollars * 100)} ${e.dollars > 0.01 ? "cents" : "cent"} in HBAR. Pay some in, then press the button above again.`, { fund: card });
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
  part("stop").addEventListener("click", () => {
    stop?.abort();
    pending(undefined);
    wallet?.leave(); // and HashPack forgets what it was about to ask
    busy(false);
    line.show("idle", HINT);
  });
  part("leave").addEventListener("click", async () => {
    stop?.abort();
    pending(undefined);
    await wallet?.leave();
    go();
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
