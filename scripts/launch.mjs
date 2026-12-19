// The launch, as one command:
//
//   node scripts/launch.mjs --start 2027-02-01 --commission-to 0.0.12345
//
// It makes a key if there is none, waits until the accounts have the HBAR they need, deploys HashProve's three contracts, launches the
// $ANTS contract with both versions of FlashProve, and compares all of it with this package. For that, it runs the commands that
// docs/MAINNET.md has one by one. Each one shows its price, and signs only after your password and, on mainnet, the word "mainnet".
// If it stops, run the same command again: what is there already is only checked.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { deployments } from "../src/contracts.js";
import { hbarPrice, read } from "../src/hedera.js";
import { record, say, signing } from "../src/terminal.js";
import { sleep, stop } from "../src/util.js";

const text = { type: "string" };
const { values: o } = parseArgs({
  options: {
    start: text,
    "commission-to": text,
    proposer: text,
    "password-file": text,
    network: { ...text, default: "mainnet" },
    account: { ...text, default: "hashprove-project" },
  },
});
const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const VERSIONS = ["--program", "trustless-ai-1.1.1", "--program", "hashprove-flashprove2-0.1.0"]; // FlashProve 0.16 and 2
const MOST = { HashProve: 0.51, AntsMine: 4 }; // dollars. Both together really cost about 2

const run = (args, stdio) => spawnSync(process.execPath, [CLI, ...args, "--network", o.network], { stdio, encoding: "utf8" });

function step(what, ...args) {
  say();
  say(`--- ${what}`);
  if (run(args, "inherit").status !== 0) stop("this step did not come to its end. The lines above say why");
}

/** Waits until an account holds so much HBAR. */
async function filled(net, account, least, what) {
  for (let told = false; ; told = true) {
    const found = await read(net, `/api/v1/accounts/${account}?transactions=false`);
    const missing = least - (found?.balance?.balance ?? 0) / 1e8;
    if (missing <= 0) return;
    if (!told) {
      say();
      say(`Send ${Math.ceil(missing)} HBAR to ${account}, ${what}. This goes on by itself when they arrive.`);
    }
    await sleep(3_000);
  }
}

async function launch() {
  const net = signing(o);
  const start = o.start ?? stop("--start takes the first day, such as 2027-02-01");
  const wallet = o["commission-to"] ?? stop("--commission-to takes the account that earns the commissions");
  const sign = ["--account", o.account, ...(o["password-file"] ? ["--password-file", o["password-file"]] : [])];

  step("1 of 4: the key that signs", "account", o.account, ...sign.slice(2));
  const { account } = JSON.parse(run(["account", o.account, "--json"], ["inherit", "pipe", "inherit"]).stdout);
  const there = deployments(net, record(net));
  const most = Object.entries(MOST).reduce((sum, [name, dollars]) => sum + (there.at(name) ? 0 : dollars), 0);
  await filled(net, account, most / (await hbarPrice(net)), "which pays for all this. Most of it stays there");
  if (!there.at("AntsMine")) await filled(net, wallet, 1e-8, "which gets the commissions. A new contract pays no empty account");

  step("2 of 4: HashProve's contracts", "deploy", ...sign);
  const terms = ["--start", start, ...VERSIONS, "--commission-to", wallet, "--proposer", o.proposer ?? account];
  step("3 of 4: $ANTS", "mine", "launch", ...terms, ...sign);
  step("4 of 4: what Hedera has now", "contract");
  step("And the mine", "mine", "status");

  const { token } = deployments(net, record(net)).done;
  say();
  say(`LIVE on ${net.name}. The addresses are in ${record(net)}`);
  say(`Now allow the token ${token} in the wallet of ${wallet}. Until then, its 0.01% of the ANTS waits in the mine`);
}

launch().catch((e) => {
  console.error(`\nSTOPPED: ${e.message}\nYou can run the same command again. It goes on where it stopped.`);
  process.exitCode = 1;
});
