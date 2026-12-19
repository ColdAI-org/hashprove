// `hashprove account`: a key for people who have none, where to send HBAR, and how far it goes.
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Wallet } from "ethers";
import { harness } from "./harness.js";

const PASSWORD = "six random words for this test";
let h, password, folder;
before(async () => {
  h = await harness();
  password = join(h.dir, "account-password");
  writeFileSync(password, PASSWORD + "\n");
  folder = join(h.dir, ".foundry", "keystores");
});
after(() => h?.close());
const account = (...args) => ["account", ...args, "--network", "testnet", "--mirror", h.net.mirror, "--password-file", password];
const json = async (...args) => JSON.parse((await h.ok(...account(...args), "--json")).out);

test("it makes a key that only the password opens, and says where to send HBAR", async () => {
  const r = await h.ok(...account());
  const file = join(folder, "hashprove-testnet");
  const address = /address +(0x\w{40})/.exec(r.out)[1];
  assert.equal((await Wallet.fromEncryptedJson(readFileSync(file, "utf8"), PASSWORD)).address, address);
  assert.equal(statSync(file).mode & 0o777, 0o600, "nobody else on the computer can read it");
  assert.match(r.out, /Copy this file to a safe place/);
  assert.match(r.out, /Pay in HBAR to 0x\w{40}\. On testnet it is free/);
  assert.equal((r.out + r.err).includes(PASSWORD), false);
});

test("a key that exists is shown, and never written over", async () => {
  const file = join(folder, "hashprove-testnet");
  const before = readFileSync(file);
  const r = await json();
  assert.equal(r.address, Wallet.fromEncryptedJsonSync(before.toString(), PASSWORD).address);
  assert.equal(r.account, undefined, "no HBAR yet, so no account");
  assert.deepEqual(readFileSync(file), before);
});

test("for apps, it picks the password itself and keeps it, and says what that means", async () => {
  const kept = join(h.dir, ".hashprove", "apps.password");
  const apps = ["account", "apps", "--network", "testnet", "--mirror", h.net.mirror, "--keep-password"];
  const r = await h.ok(...apps);
  assert.match(r.out, /Every program that you run can now spend what is in this account, without asking you\. So pay in only a little\./);
  const picked = readFileSync(kept, "utf8").trim();
  assert.match(picked, /^[\w-]{32}$/);
  assert.equal((r.out + r.err).includes(picked), false);
  assert.deepEqual([kept, join(folder, "apps")].map((file) => statSync(file).mode & 0o777), [0o600, 0o600]);
  const wallet = await Wallet.fromEncryptedJson(readFileSync(join(folder, "apps"), "utf8"), picked);
  assert.equal(wallet.address, /address +(0x\w{40})/.exec(r.out)[1]);
  const again = JSON.parse((await h.ok(...apps, "--json")).stdout);
  assert.deepEqual([again.address, readFileSync(kept, "utf8").trim()], [wallet.address, picked], "the second time, it only shows the account");

  // A key whose password somebody has in their head stays as it is.
  const own = ["account", "--network", "testnet", "--mirror", h.net.mirror, "--keep-password"];
  await h.fails(2, /has a password of your own\. Make another key for apps with "hashprove account apps --network testnet --keep-password"/, ...own);
  await h.fails(2, /so leave out --password-file/, ...own, "--password-file", password);
});

test("the key that it makes signs by itself, and no other one does", async () => {
  const sign = ["topic", "--network", "local", "--password-file", join(h.dir, "password")];
  await h.fails(2, /there is no key to sign with\. Make one with "hashprove account --network local"/, ...sign);
  writeFileSync(join(folder, "hashprove-local"), readFileSync(join(h.dir, "key.json")));
  assert.match((await h.ok(...sign)).out, /^topic +0\.0\.\d+$/m);
});

test("once HBAR has arrived, it shows the account and how far the money goes", async () => {
  const { address } = await json();
  const found = { account: "0.0.3003", evm_address: address.toLowerCase(), deleted: false, balance: { balance: 10e8 } };
  h.net.state.accounts.set(found.account, found);
  const r = await h.ok(...account());
  assert.match(r.out, /account +0\.0\.3003/);
  assert.match(r.out, /balance +10 HBAR, about \$0\.50/);
  assert.match(r.out, /enough for +about 2,500 seals, or 16 mined proofs/);
  h.net.state.accounts.set(found.account, { ...found, deleted: true });
  await h.fails(2, /was deleted/, ...account());
});

test("Foundry's own files work too, and what is no key is left alone", async () => {
  const theirs = JSON.parse(readFileSync(join(folder, "hashprove-testnet"), "utf8"));
  const { address } = theirs;
  delete theirs.address;
  writeFileSync(join(folder, "from-foundry"), JSON.stringify(theirs));
  h.net.state.accounts.clear();
  assert.equal((await json("from-foundry")).address.toLowerCase().slice(2), address.replace(/^0x/, "").toLowerCase());
  writeFileSync(join(folder, "notes"), "not a key");
  await h.fails(2, /is not a keystore/, ...account("notes"));
  assert.equal(readFileSync(join(folder, "notes"), "utf8"), "not a key");
  await h.fails(2, /a key's name can have/, ...account("../elsewhere"));
  writeFileSync(password, "short\n");
  await h.fails(2, /take at least 12 characters/, ...account("another"));
  assert.throws(() => statSync(join(folder, "another")));
});
