// The form for a visitor's own proof or receipt. The answer comes from the same code as the command line's, see checker/.
import { commitmentIn } from "../regions.js";
import { inspect, run, runText, warmUp } from "./checker.js";
import { $, Strip, aside, sentence } from "./strip.js";
import { explain, plainly, showSeal } from "./words.js";

const ID = "0\\.0\\.[1-9]\\d*";
const RECORD = new RegExp(`^${ID}/[1-9]\\d*$`);
const REFERENCE = new RegExp(`^(${ID}/[1-9]\\d*|hcs://1/${ID}|nft/${ID}/[1-9]\\d*)$`);
const HEX = /^(0x)?[0-9a-f]{64}$/i;
/** The public files of a model that count, wherever the chosen folder has them. */
const MODEL_FILE = /(?:^|\/)(config\/(?:policy\.txt|layout\.txt|KL\.bin)|ivk\/key\.bin|ivk\/leaf\/(?:0|[1-9]\d*)\.bin)$/;
const LARGEST = 700_000; // the receipt of a text of 100,000 bytes, if every one of them needs six in JSON

const root = $("#check");
if (root) {
  const strip = new Strip(root, { empty: "Nothing here yet" });
  const form = $("form", root);
  const field = (id) => $(`#${id}`);
  const text = (id) => field(id).value.trim();
  const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
  let file = null; // the chosen one: { name, bytes, network, text }. A proof has no network, and only a text's receipt has a text

  // ---------------------------------------------------------------------------------------------- the form

  const byRecord = () => RECORD.test(text("model"));
  const isReceipt = () => file?.network !== undefined;
  /** Asks only for what this proof and this model need. */
  function fit() {
    $("#own-file").hidden = !file;
    $("#own-ref").hidden = !!file;
    $("#own-name").textContent = file?.name ?? "";
    $('[data-for="proof"]').hidden = !!file?.text;
    if (file?.text) return;
    $('[data-for="commitment"]').hidden = byRecord(); // a model's record names its program
    field("key").hidden = text("program") !== "other";
    // A receipt names its own network. Away from mainnet that is not enough: there, the number of a record is another model.
    const network = isReceipt() ? byRecord() && file.network !== "mainnet" : byRecord() || (!file && text("ref"));
    $('[data-for="network"]').hidden = !network;
    if (!network) field("network").value = "mainnet"; // so that nobody takes an old choice for a new one
    const model = text("model");
    strip.hash("model", HEX.test(model) ? model.toLowerCase() : null, { label: "The model you expect", ...(byRecord() && { text: model }) });
  }

  function complain(id, message) {
    for (const e of form.querySelectorAll("[aria-invalid]")) e.removeAttribute("aria-invalid");
    $("#error").textContent = message ?? "";
    if (!id) return;
    field(id).closest("details")?.setAttribute("open", "");
    field(id).setAttribute("aria-invalid", "true");
    field(id).focus();
  }

  async function take(chosen) {
    complain();
    const bytes = chosen.size <= LARGEST ? await bytesOf(chosen) : new Uint8Array();
    const about = chosen.size > LARGEST ? { result: "failed", reason: "this file is too large for a proof or a receipt" } : await inspect(bytes);
    file = about.result ? null : { name: chosen.name, bytes, text: about.text, network: (about.text ?? about.receipt)?.network };
    $(".json", root).hidden = true;
    lay(about.bytes);
    if (file?.text) {
      strip.hash("model", file.text.root, { label: "What your receipt leads to" });
      strip.hash("claim", null, { label: "The hash on Hedera" });
    }
    const kind = file?.text ? `the receipt of a text, sealed${aside(file.network) || " on Hedera"}` : isReceipt() ? `the receipt of a proof${aside(file.network)}` : `a proof of ${bytes.length} bytes`;
    if (file) strip.show("idle", `${chosen.name} is ${kind}.`);
    else strip.show(about.result, `${chosen.name}: ${sentence(about.reason)}`);
    fit();
  }

  /** Puts a proof on the line, or takes it away. */
  function lay(bytes) {
    $(".file", root).hidden = !bytes;
    strip.print(bytes ?? new Uint8Array());
    strip.hash("claim", bytes && commitmentIn(bytes), { label: "The model in the proof" });
  }

  /** What to check, from the form. Complains and returns nothing when something is missing. */
  async function question() {
    const ref = text("ref");
    const model = text("model");
    const program = text("program") === "other" ? text("key") : text("program");
    if (!file && !ref) return complain("ref", "Choose a file, or give a reference.");
    if (!file && new RegExp(`^${ID}$`).test(ref)) return complain("ref", `This is a whole log. Add the number of the message with the proof, as in ${ref}/1.`);
    if (!file && !REFERENCE.test(ref)) return complain("ref", "This is not a reference. It looks like 0.0.12345/1, hcs://1/0.0.12345 or nft/0.0.12345/1.");
    if (!model) return complain("model", "Say which model you expect.");
    if (!byRecord() && !HEX.test(model)) return complain("model", "A commitment has 64 digits, from 0 to 9 and from a to f. A record looks like 0.0.12345/1.");
    if (!byRecord() && !text("program")) return complain("program", "Choose the checking program that you trust.");
    if (!byRecord() && text("program") === "other" && !HEX.test(program)) return complain("key", "The key of a program has 64 digits, from 0 to 9 and from a to f.");

    const [request, reply, flashproveProof] = ["request", "reply", "full"].map((id) => field(id).files[0]);
    const folder = [...field("folder").files];
    const some = request || reply || flashproveProof || folder.length;
    if (some && !(request && reply)) return complain(request ? "reply" : "request", "To tie the proof to your text, choose both of the first two files.");
    if (!flashproveProof !== !folder.length) return complain(flashproveProof ? "folder" : "full", "FlashProve 0.16 needs all four files. For FlashProve 2, leave the last two empty.");
    const tie = some ? { request: await bytesOf(request), reply: await bytesOf(reply) } : {};
    if (flashproveProof) {
      Object.assign(tie, { flashproveProof: await bytesOf(flashproveProof), modelFiles: {} });
      for (const f of folder) {
        const path = MODEL_FILE.exec(f.webkitRelativePath)?.[1];
        if (path) tie.modelFiles[path] = await bytesOf(f);
      }
    }
    return {
      proof: file ? file.bytes : ref,
      options: { ...(byRecord() ? { model } : { commitment: model, program }), ...(!$('[data-for="network"]').hidden && { network: text("network") }) },
      tie,
    };
  }

  // ---------------------------------------------------------------------------------------------- the answer

  const took = (seconds) => `Checked in ${seconds} seconds, by your own browser.`;
  const NOTHING = [["Shown", ["Nothing yet. This is neither a pass nor a failure."]]];
  const refused = ({ reason, revoked }, why) => [
    ...(revoked?.reason ? [["What its provider wrote", [`“${revoked.reason}”`]]] : []),
    ["Shown", [why ?? "Nothing. Do not rely on this proof."]],
  ];

  function tell({ seconds, strict, ...answer }) {
    const { result, reason, missing } = answer;
    if (result === "passed" || result === "close") {
      const { shown, left } = explain(answer);
      strip.hash("model", answer.commitment);
      strip.hash("claim", answer.commitment);
      const place = missing.includes("testnet only") ? ` This is${aside("testnet")}.` : "";
      const close = "The verdict is WITHIN LIMITS: close to what the model gives. That is evidence, and not proof. ";
      strip.show(result, (result === "close" ? close : "") + took(seconds) + place, [["Shown", shown], ["Not shown", left]]);
    } else strip.show(result, sentence(plainly(reason)), result === "failed" ? refused(answer) : NOTHING);
    return strict ?? answer;
  }

  function tellText({ seconds, ...answer }) {
    const { result, reason } = answer;
    if (result === "passed") {
      strip.hash("claim", file.text.root);
      showSeal(strip, answer, took(seconds));
    } else strip.show(result, sentence(reason), result === "failed" ? refused(answer, "Nothing. Do not rely on this receipt.") : NOTHING);
    return answer;
  }

  form.addEventListener("input", (e) => {
    complain();
    if (e.target.type !== "file") fit();
  });
  field("file").addEventListener("change", ({ target }) => target.files[0] && take(target.files[0]));
  $("#own-forget").addEventListener("click", () => {
    file = null;
    field("file").value = "";
    $(".json", root).hidden = true;
    lay();
    strip.show("empty", "Choose a file, or drop it anywhere on this page.");
    fit();
    field("ref").focus();
  });
  form.addEventListener("focusin", warmUp, { once: true });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    complain();
    const asked = file?.text ? null : await question();
    if (!asked && !file?.text) return;
    const button = $('[type="submit"]', form);
    button.disabled = true;
    const offline = file && !file.text && !byRecord() && !isReceipt();
    strip.show("checking", offline ? "Your browser is doing the work." : "Your browser is reading the public ledger.");
    const answer = asked ? tell(await run(asked)) : tellText(await runText(file.bytes));
    button.disabled = false;
    $(".json code", root).textContent = JSON.stringify(answer, null, 2);
    $(".json", root).hidden = false;
    const { top } = $(".strip", root).getBoundingClientRect();
    if (top < 0 || top > innerHeight / 3) $(".strip", root).scrollIntoView();
  });

  // ---------------------------------------------------------------------------------------------- dropping a file

  const brings = (e) => e.dataTransfer?.types.includes("Files") && !e.target.closest?.('input[type="file"]');
  const dropping = (on) => document.documentElement.classList.toggle("dropping", on);
  addEventListener("dragover", (e) => {
    if (!brings(e)) return;
    e.preventDefault();
    dropping(true);
  });
  addEventListener("dragleave", (e) => e.relatedTarget || dropping(false));
  addEventListener("drop", (e) => {
    dropping(false);
    if (!brings(e)) return;
    e.preventDefault();
    if (!e.dataTransfer.files[0]) return;
    root.scrollIntoView();
    take(e.dataTransfer.files[0]);
  });
  fit(); // browsers bring back what was typed before a reload
}
