// `hashprove account`, for people who have no key for this tool yet. It makes one, says how to pay HBAR in, waits for it, and
// says how far it goes. The first payment opens the account. This command signs nothing.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Wallet, getAddress, isAddress } from "ethers";
import { hbarPrice, read } from "./hedera.js";
import { SETTINGS, ask, keptPassword, keyFile, ownKey, passwordIn, unlock } from "./keystore.js";
import { dollars, row, say, signing } from "./terminal.js";
import { readFile, sleep, stop } from "./util.js";

const COSTS = { seal: 0.0002, proof: 0.031 }; // dollars, measured on mainnet. A mined proof includes the commission
const SHORTEST = 12;
const LEAST = 0.01; // HBAR. An account with less can pay for nothing
const hbarOf = (found) => Number(found?.balance?.balance ?? 0) / 1e8;

export async function account([name], o) {
  const net = signing(o);
  name ??= ownKey(net.name);
  if (!/^[\w.-]+$/.test(name)) stop("a key's name can have letters, digits, dots, - and _");
  const file = keyFile(name);
  const keep = o["keep-password"];
  if (keep && o.passwordFile) stop("--keep-password picks a password by itself, so leave out --password-file");
  if (keep && existsSync(file) && !existsSync(keptPassword(name))) {
    const other = `hashprove account apps --network ${net.name} --keep-password`;
    stop(`the key ${name} has a password of your own. Make another key for apps with "${other}", and add --account apps to "hashprove mcp"`);
  }
  const address = existsSync(file) ? await addressIn(file, name, o) : await makeKey(file, name, o);
  row("address", address);

  let found = await look(net, address);
  if (hbarOf(found) < LEAST) {
    row("account", found?.account);
    howToPay(net, found?.account ?? address, Boolean(found));
    if (!process.stdin.isTTY || o.json) return { key: file, address, account: found?.account };
    say("Waiting for it to arrive. You can stop with Ctrl-C, and run this command again later.");
    while (hbarOf(found) < LEAST) {
      await sleep(3000);
      found = await look(net, address);
    }
  }
  const hbar = hbarOf(found);
  const worth = hbar * (await hbarPrice(net));
  const times = (cost) => Math.floor(worth / cost).toLocaleString("en-US");
  row("account", found.account);
  row("balance", `${hbar} HBAR, about ${dollars(worth)}`);
  row("enough for", `about ${times(COSTS.seal)} seals, or ${times(COSTS.proof)} mined proofs`);
  return { key: file, address, account: found.account, hbar };
}

function howToPay(net, to, open) {
  if (net.name !== "mainnet") return void say(`Pay in HBAR to ${to}. On testnet it is free: https://portal.hedera.com/faucet`);
  if (open) say(`Pay in HBAR by card: https://hashprove.dev/fund#${to}`);
  say(`${open ? "Or send HBAR" : "Send HBAR"} to ${to}, from a wallet or an exchange. Try 1 HBAR before you send more.`);
  if (open) return;
  say("The first payment opens the account, and costs the sender about 5 cents more. A wallet such as HashPack can do that, and");
  say("sells HBAR by card. An exchange that takes only numbers such as 0.0.12345 cannot: send it to your wallet first.");
}

async function look(net, address) {
  const found = await read(net, `/api/v1/accounts/${address}?transactions=false`);
  if (found?.deleted) stop(`${address} belongs to an account that was deleted. Make a key with another name`);
  return found;
}

/** Foundry leaves the address out of its files, so for those it takes the password. */
async function addressIn(file, name, o) {
  let known;
  try {
    known = JSON.parse(readFile(file, "keystore").toString("utf8")).address;
  } catch {
    stop(`${file} is not a keystore. Choose another name`);
  }
  if (typeof known === "string" && isAddress(known)) return getAddress(known);
  return (await unlock({ ...o, account: name, keystore: undefined })).address;
}

async function makeKey(file, name, o) {
  const keep = o["keep-password"];
  say(`There is no key called ${name} on this computer yet. This makes one, in a file that only ${keep ? "a" : "your"} password opens.`);
  const from = keep ? pickPassword(name) : o.passwordFile;
  const password = from ? passwordIn(from) : await ask(`A new password, at least ${SHORTEST} characters (they do not show): `, true);
  if (password.length < SHORTEST) stop(`take at least ${SHORTEST} characters, for example six random words. No key was made`);
  if (!from && (await ask("The same password again: ", true)) !== password) stop("these two differ. No key was made");

  const { address, privateKey } = Wallet.createRandom();
  const json = await new Wallet(privateKey).encrypt(password);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, json, { flag: "wx", mode: 0o600 }); // never over a key that exists
  const again = await Wallet.fromEncryptedJson(readFile(file, "keystore").toString("utf8"), password);
  if (again.address !== address) stop(`${file} does not open as it should. Do not send anything to it`);
  row("key", file);
  if (keep) {
    row("password", from);
    say("Every program that you run can now spend what is in this account, without asking you. So pay in only a little.");
    say("Copy both files to a safe place. Nobody can restore them.");
  } else say("Copy this file to a safe place, and keep the password somewhere else. Nobody can restore either of them.");
  return address;
}

/** A random password in a file that nobody else on this computer can read. */
function pickPassword(name) {
  const file = keptPassword(name);
  mkdirSync(SETTINGS, { recursive: true, mode: 0o700 });
  if (!existsSync(file)) writeFileSync(file, randomBytes(24).toString("base64url") + "\n", { flag: "wx", mode: 0o600 });
  return file;
}
