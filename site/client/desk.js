// Where a page asks HashPack for something: the steps, what to do now, the connection, and what this browser keeps meanwhile. The markup
// is `doing` in ../pages/parts.js.
import { appLink, installed, pair, phone, showWindow } from "./hashpack.js";
import { $ } from "./strip.js";

const PLACE = "HashProve"; // where this browser keeps what the privacy page lists, if it keeps anything

export const kept = () => {
  try {
    return JSON.parse(localStorage.getItem(PLACE)) ?? {};
  } catch {
    return {};
  }
};
export const remember = (change) => {
  try {
    localStorage.setItem(PLACE, JSON.stringify({ ...kept(), ...change }));
  } catch {} // a private window may refuse. Then everything still works, as long as the page stays open
};

const WHERE = { window: "in the HashPack window", code: "in HashPack on your phone", app: "in HashPack, and then come back to this page" };

/**
 * @param root the place of all this, and inside it `.doing`
 * @param project the number under which WalletConnect knows this website
 * @param network "mainnet" or "testnet"
 * @param asks for each step what to say while HashPack asks for it. Each is a function of where HashPack does that
 * @param connecting called before HashPack gets to see this page
 */
export function openDesk(root, { project, network, asks, connecting }) {
  const steps = $(".doing", root);
  const part = (name) => $(`#ask-${name}`, root);
  let wallet;
  let way = kept().way; // how HashPack is connected: "window" (in this browser), "code" (a phone, from a computer) or "app" (on this phone)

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
    if (said !== undefined) $(`[data-step="${name}"] span`, steps).textContent = said;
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

  /** Connects HashPack, unless it still is, and returns the account. */
  async function connect(signal) {
    step("connect", "");
    ask("One moment.");
    connecting?.();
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

  /** Called before HashPack asks for something, and again with the `request` as soon as HashPack can show it. */
  function tell(kind, request) {
    step(kind);
    if (way === "window" && request) showWindow();
    ask(asks[kind](WHERE[way] ?? "in HashPack"), {
      app: way === "app" && request && appLink({ requestId: request.request, sessionTopic: request.topic }),
      again: way === "window" && request && showWindow,
    });
  }

  /** What to say to somebody whose account has too little HBAR, with the way to get some. */
  function short({ message, account, dollars }) {
    const card = network === "mainnet" ? `/fund#${account}` : "https://portal.hedera.com/faucet";
    const cents = Math.ceil(dollars * 100);
    ask(`${message} You need about ${cents} ${cents > 1 ? "cents" : "cent"} in HBAR. Pay some in, then press the button above again.`, { fund: card });
  }

  return {
    /** Shows only these steps, where a page has several things to ask for. */
    use: (...names) => steps.querySelectorAll("[data-step]").forEach((li) => (li.hidden = !names.includes(li.dataset.step))),
    step,
    ask,
    connect,
    tell,
    short,
    close: () => (steps.hidden = true),
    /** The wallet, once somebody has connected it. */
    get wallet() {
      return wallet;
    },
    leave: () => wallet?.leave(),
    /** What happens when somebody presses one of the two buttons that are always there. */
    on({ stop, leave }) {
      part("stop").addEventListener("click", stop);
      part("leave").addEventListener("click", leave);
    },
  };
}
