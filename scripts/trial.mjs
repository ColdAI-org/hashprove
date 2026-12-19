// A trial of everything that HashProve writes to Hedera, for real, on the free test network:
//
//   node scripts/trial.mjs
//
// It makes a key for the test network, says where to get free HBAR for it, and then does all steps by itself in about 20 minutes.
// If it stops, run it again: it goes on where it stopped. Everything that it prints is also in trial/log.txt.
//
// The mine has days of 24 hours and votes of 14 days, and it refuses the example proofs of this package, because everybody has them.
// So the trial works with a copy of the project in trial/. In this copy, a day lasts 40 seconds and the examples count. The function
// `copy` has every difference, and there are no others.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";

const text = { type: "string" };
const { values: o } = parseArgs({
  options: { network: { ...text, default: "testnet" }, account: text, "password-file": text, "commission-to": text, folder: text, day: { ...text, default: "40" } },
});
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = o.folder ?? join(ROOT, "trial");
const STATE = join(DIR, "state.json");
const KEY = o.account ?? "hashprove-trial";
const ENOUGH = 95; // HBAR. It uses about half of them. In 24 hours, the faucet gives 100 to whoever signs in, and 10 to others
const env = { ...process.env, PATH: `${process.env.PATH}:${join(homedir(), ".foundry/bin")}` };

const print = (line) => {
  console.log(line);
  if (existsSync(DIR)) appendFileSync(join(DIR, "log.txt"), `${line}\n`);
};
const fail = (why) => {
  print(`\nSTOPPED: ${why}`);
  process.exit(1);
};

if (!["testnet", "local"].includes(o.network)) fail("the trial is for the test network only");
const faster = 86_400 / Number(o.day);
if (!Number.isInteger(faster)) fail("--day takes the seconds that a day lasts, such as 40");

// ----------------------------------------------------------------------------------------------- the copy

/** Every difference between the copy and the project. Each one has to fit exactly as often as it says. */
function copy(began) {
  for (const name of ["artifacts", "assets", "contracts", "scripts", "src", "foundry.toml", "package.json"]) {
    cpSync(join(ROOT, name), join(DIR, name), { recursive: true });
  }
  for (const name of ["fixtures", "node_modules", "vendor"]) symlinkSync(join(ROOT, name), join(DIR, name));
  const change = (name, times, from, to) => {
    const before = readFileSync(join(DIR, name), "utf8").split(from);
    if (before.length !== times + 1) fail(`${name} has changed, so the trial no longer fits it: ${from}`);
    writeFileSync(join(DIR, name), before.join(to));
  };
  const clock = (now) => `${began} + (${now} - ${began}) * ${faster}`;
  change("contracts/AntsMine.sol", 1, "return block.timestamp;", `return ${clock("block.timestamp")};`);
  change("contracts/AntsVote.sol", 1, "return block.timestamp;", `return ${clock("block.timestamp")};`);
  change("src/ants.js", 1, 'const { timestamp: now } = await chain.provider.getBlock("latest");', `const now = ${clock('(await chain.provider.getBlock("latest")).timestamp')};`);
  // The example proofs count.
  for (const example of ["7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe", "79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183"]) {
    change("contracts/AntsMine.sol", 1, `0x${example}`, `0x${"1".repeat(64)}`);
  }
  // The mine keeps no commission back, so that a single one can be paid out.
  change("contracts/AntsMine.sol", 1, "RESERVE = 5 * 10 ** 8;", "RESERVE = 0;");
  change("src/ants.js", 1, "const RESERVE = 5n * 10n ** 8n;", "const RESERVE = 0n;");

  for (const [tool, args] of [["forge", ["build"]], [process.execPath, ["scripts/artifacts.mjs"]]]) {
    const { status, error, stdout, stderr } = spawnSync(tool, args, { cwd: DIR, env, encoding: "utf8" });
    if (error?.code === "ENOENT") fail("this needs Foundry: https://getfoundry.sh");
    if (status) fail(`${tool} ${args[0]} failed:\n${stdout}${stderr}`);
  }
  // Whatever the trial did not change has to come out as the project ships it.
  for (const name of ["HashProve", "FlashProveZKVerifier", "SP1Verifier"]) {
    const [here, there] = [ROOT, DIR].map((dir) => readFileSync(join(dir, `artifacts/${name}.json`), "utf8"));
    if (here !== there) fail(`${name}.sol does not compile to the code in artifacts/${name}.json`);
  }
}

if (!existsSync(STATE)) {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const began = Math.floor(Date.now() / 1000);
  print("Building the copy for the trial. This takes about a minute.");
  copy(began);
  writeFileSync(STATE, JSON.stringify({ network: o.network, began, done: {} }));
}
const state = JSON.parse(readFileSync(STATE, "utf8"));
if (state.network !== o.network) fail(`${DIR} has a trial on ${state.network}`);

// ----------------------------------------------------------------------------------------------- the steps

function hashprove(args, key = []) {
  const all = [join(DIR, "src/cli.js"), ...args, "--network", o.network, ...key];
  const { status, stdout, stderr } = spawnSync(process.execPath, all, { cwd: DIR, env, encoding: "utf8", timeout: 900_000 });
  return { status, said: stripVTControlCharacters(stdout + stderr).trim() };
}

const SIGN = ["--account", KEY, ...(o["password-file"] ? ["--password-file", o["password-file"]] : [])];
let count = 0;

/**
 * Runs a command until it says what it should, and remembers the part in brackets. `waits`: what it says while it is too early.
 * `before`: what it says if the step has worked already, and the run broke off or the answer got lost. It counts from the second try on.
 * @param code the exit code to expect: 0 done, 1 refused as bad, 2 refused before anything was sent
 */
async function step(what, args, expected, { code = 0, waits, before, free = false } = {}) {
  count++;
  if (what in state.done) return state.done[what];
  print(`\n${count}. ${what}\n   $ hashprove ${args.join(" ")}`);
  const save = () => writeFileSync(STATE, JSON.stringify(state));
  let tried = state.begun === what;
  state.begun = what;
  save();
  const late = Date.now() + 30 * 60_000;
  let again = 5;
  for (;;) {
    const { status, said } = hashprove(args, free ? [] : SIGN);
    const found = (status === code && expected.exec(said)) || (tried && before?.exec(said));
    if (found) {
      print(said.replace(/^/gm, "   | "));
      state.done[what] = found[1] ?? "";
      save();
      return state.done[what];
    }
    const early = waits?.test(said) && Date.now() < late;
    const slow = status === 2 && /try again|no clear answer|does not (know|show)|same command again/.test(said) && again-- > 0;
    if (!early && !slow) fail(`"${what}" ended with code ${status} and said:\n${said.replace(/^/gm, "   | ")}`);
    if (slow) {
      tried = true;
      print(`   | ${said.split("\n").at(-1)}\n   Trying it again in 15 seconds.`);
    }
    await sleep(early ? 5_000 : 15_000);
  }
}

if (!o.account) {
  let told = false;
  for (;;) {
    const { status, said } = hashprove(["account", KEY, "--keep-password", "--json"]);
    if (status) fail(said);
    const { address, account, hbar = 0 } = JSON.parse(said);
    if (hbar >= ENOUGH || Object.keys(state.done).length) {
      print(`The test account is ${account}, with ${hbar} HBAR.`);
      break;
    }
    if (!told) print(`\nGet free HBAR for the test network:\n\n  1. Open https://portal.hedera.com/faucet, and sign in: without an account it gives too little\n  2. Get 100 HBAR for this address: ${address}\n\nThis run goes on by itself when they arrive.`);
    told = true;
    await sleep(5_000);
  }
}

const { address: me } = JSON.parse(o.account ? hashprove(["account", KEY, "--json", ...SIGN.slice(2)]).said : hashprove(["account", KEY, "--json"]).said);
const small = { file: "fixtures/small-1.1.1/bundle.bin", program: "trustless-ai-1.1.1", commitment: "0x79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183" };
const today = new Date().toISOString().slice(0, 10);

// The two dear ones come first, while the account is full.
await step("deploy HashProve's three contracts", ["deploy"], /SAME CODE: all three match/);
await step("launch the mine", ["mine", "launch", "--start", today, "--program", small.program, "--program", "hashprove-flashprove2-0.1.0", "--commission-to", o["commission-to"] ?? me, "--proposer", me], /LAUNCHED/);
await step("compare the contracts with the package", ["contract"], /SAME CODE/, { free: true });
await step("check the mine and its token", ["mine", "status"], /^GENUINE/m, { free: true });

await step("open a model", ["mine", "open", small.file, "--public"], /OPENED/, { before: /this model is open already/ });
await step("mine a proof", ["mine", "proof", small.file, "--public"], /MINED/, { before: /this proof was mined before/ });
await step("the same proof a second time is refused", ["mine", "proof", small.file, "--public"], /this proof was mined before/, { code: 1 });
await step("collect the reward after midnight", ["mine", "claim"], /CLAIMED ([\d,.]+) ANTS/, { waits: /nothing to claim yet/, before: /nothing to claim yet$/m });
await step("send the commission on", ["mine", "collect"], /COLLECTED/, { before: /nothing to collect yet/ });
await step("ask ANTS holders about a new version", ["mine", "propose", "trustless-ai-1.1.0", "--about", "https://hashprove.dev"], /PROPOSED/, { before: /the last vote is not closed yet/ });
await step("vote", ["mine", "vote", "yes", "all"], /VOTED/, { before: /has 0 ANTS to vote with/ });

// While the vote runs: logs, seals and the contract.
const topic = await step("make a log", ["topic"], /^topic (0\.0\.\d+)/m);
const model = await step("record a model", ["model", "--topic", topic, "--name", "Trial", "--commitment", small.commitment, "--program", small.program], /^record (0\.0\.\d+\/\d+)/m);
const receipt = await step("seal a proof", ["seal", small.file, "--topic", topic, "--program", small.program], /(\S+\.receipt\.json)/);
await step("check its receipt", ["check", receipt, "--model", model], /^PASSED/m, { free: true });
await step("read the whole log", ["audit", topic], /UNBROKEN/, { free: true });
if (!existsSync(join(DIR, "trial.txt"))) writeFileSync(join(DIR, "trial.txt"), "This text was sealed in a trial.\n");
await step("seal a text", ["text", "seal", "trial.txt"], /SEALED/, { before: /trial\.txt\.seal\.json exists already/ });
await step("check the sealed text", ["text", "check", "trial.txt.seal.json"], /UNCHANGED/, { free: true });
const id = await step("register the model with the contract", ["register", "--commitment", small.commitment, "--program", small.program], /^model (0x[0-9a-f]{64})/m, { before: /(0x[0-9a-f]{64}) is registered already/ });
await step("have the contract check the proof", ["settle", small.file, "--model-id", id, "--public"], /SETTLED in/, { before: /ProofAlreadySettled/ });
await step("withdraw the model from the log", ["revoke", model, "--reason", "end of the trial"], /^withdrawn/m, { before: /is already withdrawn/ });
await step("withdraw the model from the contract", ["revoke", id, "--reason", "end of the trial"], /^withdrawn/m, { before: /AlreadyRevoked/ });
await step("the withdrawn model fails the check", ["check", small.file, "--model", model], /FAILED: its provider withdrew the model/, { code: 1, free: true });

await step("count the votes", ["mine", "close"], /ACCEPTED/, { waits: /the vote runs until/, before: /no vote waits to be counted/ });
await step("get the ANTS back", ["mine", "unlock"], /UNLOCKED/, { before: /has nothing to unlock/ });
await step("drop a version", ["mine", "drop", small.program], /DROPPED/, { before: /is not on the list/ });
await step("the last version that counts stays", ["mine", "drop", "hashprove-flashprove2-0.1.0"], /this is the last version that counts/, { code: 2 });

print(`\nALL ${count} STEPS WORK on ${o.network}. What they said is in ${join(DIR, "log.txt")}`);
