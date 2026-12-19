// The signing key stays in an encrypted Foundry keystore. It never comes from a command line or the environment.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { Wallet, isKeystoreJson } from "ethers";
import { Problem, readFile, stop } from "./util.js";

/** Asks at the terminal. `hidden`: nobody sees what is typed. */
export function ask(question, hidden) {
  if (!process.stdin.isTTY) stop("this needs a terminal to answer in, or --password-file and --yes");
  const output = hidden ? new Writable({ write: (chunk, encoding, done) => done() }) : process.stderr;
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  if (hidden) process.stderr.write(question);
  return new Promise((resolve, fail) => {
    rl.on("SIGINT", () => fail(new Problem("stopped: nothing was written")));
    rl.question(hidden ? "" : question, resolve);
  }).finally(() => {
    rl.close();
    if (hidden) process.stderr.write("\n");
  });
}

/** The name of the key that `hashprove account` makes, and that signs unless somebody names another one. */
export const ownKey = (network = "mainnet") => `hashprove-${network}`;
export const keyFile = (name) => join(homedir(), ".foundry", "keystores", name);
/** What this computer remembers for its user. */
export const SETTINGS = join(homedir(), ".hashprove");
/** Where the password of a key lies that `hashprove account --keep-password` made. Then nobody has to type it. */
export const keptPassword = (name) => join(SETTINGS, `${name}.password`);
export const passwordIn = (file) => readFile(file, "password file").toString("utf8").replace(/\r?\n$/, "");

export async function unlock({ account, keystore, passwordFile, network }) {
  if (account && keystore) stop("say which key signs: --account or --keystore, and not both");
  if (account && !/^[\w.-]+$/.test(account)) stop("--account takes the name of a keystore, not a path");
  const name = account ?? ownKey(network);
  const file = keystore ?? keyFile(name);
  const kept = keptPassword(name);
  if (!passwordFile && !keystore && existsSync(kept)) passwordFile = kept;
  if (!account && !keystore && !existsSync(file)) {
    stop(`there is no key to sign with. Make one with "hashprove account --network ${network ?? "mainnet"}", or name yours: --account NAME`);
  }
  const json = readFile(file, "keystore").toString("utf8");
  if (!isKeystoreJson(json)) stop("that file is not an encrypted keystore");
  const password = passwordFile ? passwordIn(passwordFile) : await ask("Keystore password: ", true);
  try {
    return await Wallet.fromEncryptedJson(json, password);
  } catch {
    return stop("the password does not open this keystore");
  }
}

export async function confirmMainnet(yes) {
  if (!yes && (await ask('This is real money. Type "mainnet" to go on: ', false)).trim() !== "mainnet") {
    stop("stopped: nothing was written");
  }
}
