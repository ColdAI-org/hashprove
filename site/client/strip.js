// Two hashes on one line: above it what we expect, below it what somebody says. And the verdict on the two.
import { bar } from "../bars.js";
import { regionsOf } from "../regions.js";

export const $ = (selector, root = document) => root.querySelector(selector);
export function el(tag, props, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const set = (e, attributes) => Object.entries(attributes).forEach(([name, value]) => e.setAttribute(name, value));
const hex = (byte) => byte.toString(16).padStart(2, "0");
export const short = (text) => (text.length > 20 ? `${text.slice(0, 8)}…${text.slice(-6)}` : text);
export const sentence = (text) => text[0].toUpperCase() + text.slice(1) + (/[.?!]$/.test(text) ? "" : ".");
/** Hedera's time, such as "1800000000.000000007", for people. */
export const moment = (timestamp) =>
  `${new Date(Number(timestamp.split(".")[0]) * 1000).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })} UTC`;
/** Said next to everything that is not from the main network. */
export const aside = (network) =>
  network === "mainnet" ? "" : ` on Hedera’s ${network === "testnet" ? "test network, which is only for tries and gets reset from time to time" : `network “${network}”`}`;

const WORDS = { idle: "Not checked yet", checking: "Checking", passed: "Passed", close: "Close, not exact", failed: "Failed", "no-verdict": "No verdict" };

export class Line {
  /** @param words what each state is called here, where it differs */
  constructor(root, words) {
    this.root = root;
    this.words = { ...WORDS, ...words };
  }

  /** Names something that we expect, or that somebody says. */
  pin(name, text, changed = false) {
    const pin = $(`[data-pin="${name}"]`, this.root);
    pin.textContent = text;
    pin.classList.toggle("changed", changed);
  }

  /** Draws and names a hash: "model" stands above the line, and "claim" hangs below it. `label` says what it is. */
  hash(name, value, { changed, label, text = value ? short(value) : "Not known yet" } = {}) {
    const hangs = name === "claim";
    const half = $(hangs ? ".hangs" : ".stands", this.root);
    Array.from(half.children, (rect, i) => set(rect, bar(value?.replace(/^0x/i, ""), i, hangs)));
    this.pin(name, text, changed);
    if (label) $(`[data-pin="${name}"]`, this.root).previousElementSibling.textContent = label;
  }

  /** @param groups [heading, list of sentences], to print below the line. In place of a sentence, a list can mix text and elements */
  show(state, why, groups = [], word = this.words[state]) {
    this.root.dataset.state = state;
    $(".word", this.root).textContent = word;
    $(".why", this.root).textContent = why;
    if (state === "checking") return;
    const found = $(".found", this.root);
    found.hidden = !groups.length;
    found.replaceChildren(
      ...groups.map(([heading, items]) => el("div", {}, el("h3", { textContent: heading }), el("ul", {}, ...items.map((i) => el("li", {}, ...[i].flat()))))),
    );
  }
}

/** A proof on its line: the model we expect above it, the model in the proof below it, and the bytes of the proof. */
export class Strip extends Line {
  constructor(root, words) {
    super(root, words);
    this.box = $(".bytes", root);
    this.readout = $(".readout", root);
    this.adopt();
    this.box.addEventListener("pointerover", ({ target }) => this.point(this.cells.indexOf(target)));
  }

  /** Takes the bytes from the page, so that what people see is what gets checked. */
  adopt() {
    this.cells = [...this.box.querySelectorAll("i")];
    this.bytes = Uint8Array.from(this.cells, (c) => parseInt(c.textContent, 16));
    this.at = 0;
  }

  print(bytes) {
    let at = 0;
    this.box.replaceChildren(
      ...(regionsOf(bytes.length) ?? []).map(([size, part, about]) => {
        const region = el("span", { className: `of-${part}` }, ...Array.from(bytes.subarray(at, (at += size)), (b) => el("i", { textContent: hex(b) })));
        region.dataset.about = about;
        return region;
      }),
    );
    this.adopt();
  }

  set(index, value, changed) {
    this.bytes[index] = value;
    this.cells[index].textContent = hex(value);
    this.cells[index].classList.toggle("changed", changed);
  }

  /** Says what a byte is for. */
  point(index) {
    const cell = this.cells[index];
    if (!cell) return;
    this.cells[this.at].classList.remove("at");
    cell.classList.add("at");
    this.at = index;
    this.readout.textContent = `Byte ${index} is ${cell.textContent}. ${cell.parentNode.dataset.about}`;
    if (this.box.tabIndex === 0) set(this.box, { "aria-valuenow": index, "aria-valuetext": this.readout.textContent });
  }

  /** Lets people change a byte, with the mouse, a finger or the keyboard. */
  editable(change) {
    this.box.tabIndex = 0;
    set(this.box, {
      role: "slider",
      "aria-label": "The bytes of the proof. Arrow keys move, and Enter changes a byte",
      "aria-valuemin": 0,
      "aria-valuemax": this.cells.length - 1,
      "aria-valuenow": this.at,
    });
    this.box.classList.add("live");
    this.box.addEventListener("focus", () => this.point(this.at));
    this.box.addEventListener("click", ({ target }) => this.cells.includes(target) && change(this.cells.indexOf(target)));
    this.box.addEventListener("keydown", (e) => {
      const row = getComputedStyle(this.box).gridTemplateColumns.split(" ").length;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row, Home: -this.at, End: this.cells.length - 1 - this.at }[e.key];
      if (step !== undefined) this.point(Math.min(Math.max(this.at + step, 0), this.cells.length - 1));
      else if (e.key === "Enter" || e.key === " ") change(this.at);
      else return;
      e.preventDefault();
    });
  }

  /** A failure has less to say than a pass. Whoever is busy changing bytes keeps them under the finger. */
  show(...args) {
    const top = () => $(".file", this.root).getBoundingClientRect().top;
    const before = top();
    super.show(...args);
    if (this.box.tabIndex === 0 && before < innerHeight) scrollBy(0, top() - before);
  }
}
