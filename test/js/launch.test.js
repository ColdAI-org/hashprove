// The launch as one command, on a local chain: it waits for the HBAR, and a second run only checks.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { harness } from "./harness.js";

const SCRIPT = fileURLToPath(new URL("../../scripts/launch.mjs", import.meta.url));
const WALLET = { account: "0.0.2002", evm_address: `0x${"2002".padStart(40, "0")}`, deleted: false, receiver_sig_required: false, balance: { balance: 0 } };

test("one command launches everything once both accounts are paid in, and a second run sends nothing", async (t) => {
  const h = await harness();
  t.after(() => h.close());
  if (!h.chain) return t.skip("Foundry is not installed");
  await h.addTokenService();
  const keys = join(h.dir, ".foundry/keystores");
  mkdirSync(keys, { recursive: true });
  copyFileSync(join(h.dir, "key.json"), join(keys, "hashprove-project"));
  const { state } = h.net;
  state.accounts.set(WALLET.account, WALLET);
  state.tinybars = 10e8;

  /** Runs it, and does what somebody at the screen would do: `when` has what they read, and what they do then. */
  const launch = (wallet, when = []) =>
    new Promise((done) => {
      const start = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
      const args = ["--network", "local", "--start", start, "--commission-to", wallet, "--password-file", join(h.dir, "password")];
      const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: h.dir, env: h.env });
      let out = "";
      for (const from of [child.stdout, child.stderr]) {
        from.on("data", async (text) => {
          out += text;
          if (when[0]?.[0].test(out)) await when.shift()[1]();
        });
      }
      child.on("close", (code) => done({ code, out }));
    });
  const nonce = async () => Number((await h.chain.rpc("eth_getTransactionCount", [h.address, "latest"])).result);

  const before = await nonce();
  const r = await launch(WALLET.account, [
    [/\nSend 81 HBAR to 0\.0\.\d+, which pays for all this/, () => (state.tinybars = 500e8)],
    [
      /\nSend 1 HBAR to 0\.0\.2002, which gets the commissions/,
      async () => {
        assert.equal(await nonce(), before, "nothing is sent before both are paid in");
        await h.chain.rpc("anvil_setBalance", [WALLET.evm_address, "0x1"]);
        state.accounts.set(WALLET.account, { ...WALLET, balance: { balance: 1e8 } });
      },
    ],
  ]);
  assert.equal(r.code, 0, r.out);
  const { token } = JSON.parse(readFileSync(join(h.dir, "deployments/local.json"), "utf8"));
  const order = [/SAME CODE/, /LAUNCHED: the first day is/, /SAME CODE/, /^GENUINE/m, /^LIVE on local\. The addresses are in deployments\/local\.json$/m];
  order.push(new RegExp(`Now allow the token ${token.replaceAll(".", "\\.")} in the wallet of 0\\.0\\.2002`));
  let rest = r.out;
  for (const line of order) {
    const found = line.exec(rest);
    assert.ok(found, `${line} is missing, or too early:\n${r.out}`);
    rest = rest.slice(found.index + found[0].length);
  }

  const was = [await nonce(), state.sent];
  const again = await launch(WALLET.account);
  assert.equal(again.code, 0, again.out);
  assert.match(r.out, /local: about \$1\.70 and at most \$4\.00/);
  assert.doesNotMatch(again.out, /at most \$/, "what sends nothing names no price");
  const other = await launch(h.address);
  assert.equal(other.code, 1);
  assert.match(other.out, /exists already, with other terms[^]*STOPPED: this step did not come to its end[^]*You can run the same command again/);
  assert.deepEqual([await nonce(), state.sent], was, "neither sends anything");
});
