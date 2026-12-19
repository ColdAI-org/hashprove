// What an answer of the checker means, in words for people. The answer itself is the one that the command line prints.
import { $, aside, el, moment, short } from "./strip.js";

/** The checking programs that HashProve knows, by their keys: what each is called, and whether its proofs are about a batch. */
const PROGRAMS = Object.fromEntries(Array.from($("#program")?.options ?? [], ({ dataset, value }) => [dataset.key, { name: value, batch: dataset.kind === "batch" }]));

const ONE_SERVER = "That the server told the truth. Your browser asked one copy of the ledger. The command line can ask two.";

/** What `missing` in src/check.js can hold. A sentence that is not here is shown as it comes. */
const MISSING = [
  [/^the source of the model is not checked/, "Where you got the model from. If it came from whoever sent the proof, this shows nothing."],
  [/^not tied to a prompt and reply/, "Which reply it is. Some reply came from this model, and a proof alone does not say which one."],
  [/^the prompt and reply it shows are not checked/, "That the prompt and the reply next to it are the real ones."],
  [/^only some tokens covered/, "The whole text. Only these tokens were checked."],
  [/^evidence and not proof/, "Proof. A score above 0 is evidence, and not proof."],
  [/^who picked the seed/, "Who picked the seed. Whoever did could choose among many replies."],
  [/^withdrawal not looked up/, "Whether its provider has withdrawn this model since. The model’s record on Hedera would say so."],
  [/^its program is unknown/, "What that checking program does. HashProve does not know it."],
  [/^the certificate's name and text/, "That the certificate’s name and text are right. Whoever made it wrote them."],
  [/^its collection has a metadata key/, "Where this NFT will point tomorrow. Somebody holds a key that can change it."],
  [/^others can write to or delete the log (.*)/, (log) => `That the log ${log} stays as it is. Others can write to it or delete it.`],
  [/^only one mirror node asked/, ONE_SERVER],
  [/^testnet only/, "Anything about Hedera’s main network. This is from the test network."],
  [/^its provider withdrew the model/, ""], // withdrawn() says it, with the reason
];
function inWords(missing) {
  const [pattern, words] = MISSING.find(([p]) => p.test(missing)) ?? [];
  if (!pattern) return missing[0].toUpperCase() + missing.slice(1) + ".";
  return typeof words === "function" ? words(pattern.exec(missing)[1]) : words;
}

/** Why a provider took a model back, in its own words. */
const withdrawn = ({ timestamp, reason }) =>
  `That the model is still in use. Its provider withdrew it on ${moment(timestamp)}${reason ? `, and wrote: “${reason}”` : ""}.`;

/** The link to a seal on HashScan. It opens beside this page, which can still hold a receipt that nobody has saved. */
const look = ({ hashscan }) => (hashscan ? [" ", el("a", { href: hashscan, target: "_blank", rel: "noopener noreferrer", textContent: "See it on HashScan" }), "."] : []);

/** What a proof that holds shows, and what it leaves open. */
export function explain({ verdict, model, commitment, program, covers, sealed, published, hashinal, missing }) {
  const network = missing.includes("testnet only") ? "testnet" : "mainnet";
  const place = ({ topic, sequence, timestamp }) => `${moment(timestamp)}, ${sequence ? `message ${sequence} of ` : ""}${topic}${aside(network)}`;
  const who = model ? `The model “${model.name}” (${model.ref})` : `The model ${short(commitment)}`;
  const { name = short(program), batch } = PROGRAMS[program] ?? {};
  const reply = covers ? "this reply to this prompt" : `the ${batch ? "replies" : "reply"} that this proof is about`;
  const shown = [
    verdict === "YES" ? `${who} gave ${reply}.` : `${who} gives something close to ${reply}. This is evidence, and not proof.`,
    covers && `The proof covers ${covers}.`,
    `The proof is valid. Succinct’s verifier accepted it, here in your browser, for the program ${name}.`,
    sealed && [`It was sealed on Hedera: ${place(sealed)}.`, ...look(sealed)],
    (published ?? hashinal) && `It is public on Hedera: ${place(published ?? hashinal)}.`,
  ];
  const left = [model?.revoked && withdrawn(model.revoked), ...missing.map(inWords), "That the reply is true."];
  return { shown: shown.filter(Boolean), left: left.filter(Boolean) };
}

/** A refusal, for people who do not know the files of FlashProve. */
export function plainly(reason) {
  if (/it looks like plain text/.test(reason)) {
    return (
      "One of your files holds plain text. FlashProve keeps the prompt and the reply as numbers, one for each piece of a word. " +
      "Ask whoever made the proof for the files that it was made with."
    );
  }
  if (/^to tie the proof to a prompt/.test(reason)) {
    return "FlashProve 0.16 needs all four files. For FlashProve 2, two are enough, and the second one is the provider’s file for your reply.";
  }
  return reason.replace(/: [0-9a-f]{64}$/, "");
}

const start = (text) => (text.length > 300 ? `${text.slice(0, 300).replace(/\p{Surrogate}$/u, "")}…` : text);

/**
 * Shows that a text leads to its seal, and what that means. `seal` is what `hashprove text check --json` prints. Like that
 * command, this takes nothing but the main network for a pass: a seal on a network for tries has to look different.
 */
export function showSeal(line, seal, more) {
  const { text, timestamp, network, topic, sequence } = seal;
  const real = network === "mainnet";
  const shown = [
    [`${real ? "Exactly" : `By the clock of ${network}, exactly`} this text existed on ${moment(timestamp)}:`, el("blockquote", { textContent: start(text) })],
    [`Its seal is message ${sequence} of ${topic} on ${real ? "Hedera’s main network. Hedera set the time" : network}.`, ...look(seal)],
  ];
  const left = [
    !real && `That this lasts. After the next reset of ${network}, nobody can check this seal any more.`,
    "Who wrote it, or which model.",
    "That it is true.",
    "That it was new. It can be older than its seal.",
    "That it was the only answer. Somebody can seal ten and show you one.",
    ONE_SERVER,
  ];
  const groups = [["Shown", shown], ["Not shown", left.filter(Boolean)]];
  if (real) line.show("passed", `Since ${moment(timestamp)}. ${more}`, groups, "Unchanged");
  else {
    const why = `A network for tries, which is reset from time to time. The seal there is from ${moment(timestamp)}. ${more}`;
    line.show("close", why, groups, `${network[0].toUpperCase()}${network.slice(1)} only`);
  }
}
