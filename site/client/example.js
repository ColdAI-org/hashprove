// The proof at the top of the first page. It is real, and it is on the page itself, so checking it needs no network.
import { commitmentIn } from "../regions.js";
import { run, warmUp } from "./checker.js";
import { $, Strip, sentence } from "./strip.js";
import { explain } from "./words.js";

const root = $("#example");
if (root) {
  const strip = new Strip(root);
  const { model, program, otherModel, otherProgram } = root.dataset;
  const original = strip.bytes.slice();
  const pins = { model, program };
  const start = strip.cells.findIndex((cell) => cell.closest(".of-proof"));
  let turn = 0;

  /** What is not as it was, in words. */
  function changes() {
    const bytes = [...original.keys()].filter((i) => strip.bytes[i] !== original[i]);
    const hex = (b) => b.toString(16).padStart(2, "0");
    return [
      ...bytes.slice(0, 3).map((i) => `Byte ${i}. It was ${hex(original[i])}, and now it is ${hex(strip.bytes[i])}.`),
      bytes.length > 3 && `And ${bytes.length - 3} more bytes.`,
      pins.model !== model && "The model that we expect. The proof is about another one.",
      pins.program !== program && "The program that we trust. The proof comes from another one.",
    ].filter(Boolean);
  }

  async function check() {
    const mine = ++turn;
    const claim = commitmentIn(strip.bytes);
    strip.hash("model", pins.model, { changed: pins.model !== model });
    strip.hash("claim", claim, { changed: claim !== model });
    strip.pin("program", pins.program, pins.program !== program);
    const slow = setTimeout(() => strip.show("checking", "Your browser is loading the check."), 200);
    const answer = await run({ proof: strip.bytes.slice(), options: { commitment: pins.model, program: pins.program } });
    clearTimeout(slow);
    if (mine !== turn) return;

    const { result, reason, seconds } = answer;
    const changed = changes();
    if (result === "passed") {
      const missing = answer.missing.filter((m) => m.startsWith("not tied")); // the rest is about a model that somebody runs
      const { shown, left } = explain({ ...answer, missing });
      strip.show("passed", `Checked in ${seconds} seconds, by your own browser.`, [
        ["Shown", shown],
        [
          "Not shown",
          [
            ...left,
            "That this is the right model to expect. Here, this page says so. For your own proof, ask the model’s maker, and never whoever sends you the proof.",
            "Anything about a real product. This model is a test: it has the shape of Llama 4 Maverick and made-up weights.",
          ],
        ],
      ]);
      $("#took").textContent = `${seconds} seconds on your device`;
    } else if (result === "failed") {
      strip.show("failed", sentence(reason.replace(/: [0-9a-f]{64}$/, "")), [
        ["What you changed", changed],
        ["Shown", ["Nothing. A proof passes only as a whole, and only for its own model and its own program."]],
      ]);
    } else {
      strip.show("no-verdict", sentence(reason));
      return;
    }
    $(".legend", root).hidden = true;
    if ($(".cheat", root).hidden) {
      $(".cheat", root).hidden = false;
      strip.editable(flip);
    }
    $('[data-cheat="undo"]').disabled = !changed.length;
    if (changed.length) strip.readout.textContent = `${result === "failed" ? "Failed" : "Passed"}. ${changed.at(-1)}`;
  }

  function flip(index) {
    const value = strip.bytes[index] ^ 1;
    strip.set(index, value, value !== original[index]);
    strip.point(index);
    check();
  }
  const cheats = {
    byte: () => flip(start + Math.floor(Math.random() * 160)), // in the first half of the zero-knowledge proof
    model: () => ((pins.model = pins.model === model ? otherModel : model), check()),
    program: () => ((pins.program = pins.program === program ? otherProgram : program), check()),
    undo() {
      original.forEach((value, i) => strip.set(i, value, false));
      Object.assign(pins, { model, program });
      check();
    },
  };
  for (const button of root.querySelectorAll("[data-cheat]")) button.addEventListener("click", cheats[button.dataset.cheat]);

  const go = $("#try");
  for (const interest of ["pointerenter", "focus", "touchstart"]) go.addEventListener(interest, warmUp, { once: true, passive: true });
  go.addEventListener("click", async () => {
    await check();
    for (const part of [".claimed", ".verdict"]) $(part, root).scrollIntoView({ block: "nearest" });
  });
}
