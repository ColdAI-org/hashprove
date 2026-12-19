// Runs the command line as a user does: Hedera's SDK against a stand-in network, contracts on a local chain.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Interface, Transaction, Wallet, getCreateAddress, toQuantity } from "ethers";
import { fakeHedera, selfKey } from "./fake-hedera.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = join(ROOT, "src/cli.js");
const bundle = (n) => join(ROOT, `fixtures/${n}/bundle.bin`);
export const FULL = { file: bundle("full-size"), commitment: "7a285919b43961861d9839530c26725accf26aa6d74e3c2afa31b9dc6bcd18fe", program: "trustless-ai-1.1.2" };
export const SMALL = { file: bundle("small"), commitment: "79a5a2bc7a469b40df73dedf40abeb740671e8ae8077738bd3743897aeb22183", program: "trustless-ai-1.1.0" };
export const SMALL_111 = { ...SMALL, file: bundle("small-1.1.1"), program: "trustless-ai-1.1.1" }; // the same reply, proven again
// The first account of every local test chain. Its key is public, and worth nothing anywhere else.
export const DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const PASSWORD = "only for this test";

const freePort = () =>
  new Promise((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => done(port));
    });
  });

/** A local chain, or null without Foundry. */
async function startChain() {
  const port = await freePort();
  const anvil = spawn("anvil", ["--port", port, "--chain-id", "298", "--hardfork", "cancun", "--silent"], { stdio: "ignore" });
  const rpc = async (method, params = []) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const res = await fetch(`http://127.0.0.1:${port}`, { method: "POST", headers: { "content-type": "application/json" }, body });
    return res.json();
  };
  const up = await new Promise((done) => {
    anvil.on("error", () => done(false));
    const started = Date.now();
    const poll = () =>
      rpc("eth_chainId").then(
        () => done(true),
        () => (Date.now() - started > 10_000 ? done(false) : setTimeout(poll, 100)),
      );
    poll();
  });
  return up ? { rpc, stop: () => anvil.kill() } : (anvil.kill(), null);
}

/**
 * A relay that counts like Hedera's: HBAR has 18 decimals for wallets, and 8 for contracts. `relay.hook(call, answer)`
 * can look at each call, and change its answer. If it throws, the answer gets lost.
 */
async function startRelay(chain) {
  const relay = { hook: null };
  const sent = new Map(); // the hash that the wallet computed => the one on the local chain
  const inside = (call) => (call?.value ? { ...call, value: toQuantity(BigInt(call.value) / 10n ** 10n) } : call);
  async function answer({ method, params }) {
    if (method === "eth_sendRawTransaction") {
      const tx = Transaction.from(params[0]);
      const { from, to, data, value, nonce, gasLimit } = tx;
      const r = await chain.rpc("eth_sendTransaction", [inside({ from, to, data, value: toQuantity(value), nonce: toQuantity(nonce), gas: toQuantity(gasLimit) })]);
      if (r.result) sent.set(tx.hash, r.result);
      return r.result ? { result: tx.hash } : r;
    }
    if (["eth_getTransactionReceipt", "eth_getTransactionByHash"].includes(method)) {
      const r = await chain.rpc(method, [sent.get(params[0]) ?? params[0]]);
      if (r.result) r.result[method === "eth_getTransactionByHash" ? "hash" : "transactionHash"] = params[0];
      return r;
    }
    if (method === "eth_getBalance") {
      const { result } = await chain.rpc(method, params);
      return { result: toQuantity(BigInt(result) * 10n ** 10n) };
    }
    return chain.rpc(method, ["eth_call", "eth_estimateGas"].includes(method) ? [inside(params[0]), ...params.slice(1)] : params);
  }
  const server = createHttp(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const call = JSON.parse(body);
    let result, error;
    try {
      ({ result, error } = await (relay.hook?.(call, answer) ?? answer(call)));
    } catch {
      return res.destroy();
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: call.id, ...(error ? { error } : { result }) }));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return Object.assign(relay, { url: `http://127.0.0.1:${server.address().port}`, stop: () => (server.closeAllConnections(), server.close()) });
}

/** Lists the contracts of the local chain the way Hedera's mirror node does: with what created them. */
function listContracts(chain, state) {
  let next = 1;
  const list = async (address, bytecode) => {
    const at = address.toLowerCase();
    const number = 90_000_000 + state.contracts.size;
    const { result: runtime_bytecode } = await chain.rpc("eth_getCode", [at, "latest"]);
    if (runtime_bytecode !== "0x") state.contracts.set(at, { contract_id: `0.0.${number}`, evm_address: at, admin_key: selfKey(number), deleted: false, bytecode, runtime_bytecode });
  };
  return async (address) => {
    const last = Number((await chain.rpc("eth_blockNumber")).result);
    for (; next <= last; next++) {
      const { result } = await chain.rpc("eth_getBlockByNumber", [toQuantity(next), true]);
      for (const tx of result.transactions.filter((t) => !t.to)) {
        const { contractAddress } = (await chain.rpc("eth_getTransactionReceipt", [tx.hash])).result;
        await list(contractAddress, tx.input);
        await list(getCreateAddress({ from: contractAddress, nonce: 1 }), null); // what that contract made itself: the votes of the mine
      }
    }
    return state.contracts.get(address.toLowerCase()) ?? null;
  };
}

const slot = (n) => "0x" + n.toString(16).padStart(40, "0");
const TOKEN = 0x1001; // the first token that the stand-in creates

/** Puts Hedera's token and exchange rate services onto the local chain, as far as the mine can tell. */
async function addTokenService(chain, state) {
  execFileSync("forge", ["build", "-q"], { cwd: ROOT });
  const built = (name) => JSON.parse(readFileSync(join(ROOT, `out/AntsMine.t.sol/${name}.json`), "utf8"));
  const service = built("FakeTokenService");
  await chain.rpc("anvil_setCode", [slot(0x167), service.deployedBytecode.object]);
  await chain.rpc("anvil_setCode", [slot(0x168), built("FakeRates").deployedBytecode.object]);
  await chain.rpc("anvil_setCode", [slot(TOKEN), built("FakeToken").deployedBytecode.object]);

  const abi = new Interface(service.abi);
  const ask = async (method, ...args) => {
    const { result } = await chain.rpc("eth_call", [{ to: slot(0x167), data: abi.encodeFunctionData(method, args) }, "latest"]);
    return abi.decodeFunctionResult(method, result);
  };
  state.findToken = async (id) => {
    const address = slot(Number(id.split(".")[2]));
    const [t, decimals] = await ask("infoOf", address);
    if (!t.symbol) return null;
    const keys = Object.fromEntries(["admin", "kyc", "freeze", "wipe", "supply", "fee_schedule", "pause"].map((k) => [`${k}_key`, null]));
    const owner = async (a) => (await state.findContract(a)).contract_id;
    for (const { keyType, key } of t.tokenKeys) {
      if (keyType !== 16n) throw new Error("the mine made a key that this stand-in does not know");
      keys.supply_key = selfKey(Number((await owner(key.contractId)).split(".")[2]));
    }
    return {
      token_id: id,
      type: "FUNGIBLE_COMMON",
      name: t.name,
      symbol: t.symbol,
      memo: t.memo,
      decimals: String(decimals),
      supply_type: t.tokenSupplyType ? "FINITE" : "INFINITE",
      max_supply: String(t.maxSupply),
      initial_supply: "0",
      total_supply: String((await ask("supplyOf", address))[0]),
      treasury_account_id: await owner(t.treasury),
      ...keys,
      metadata_key: null,
      freeze_default: t.freezeDefault,
      deleted: false,
      custom_fees: { fixed_fees: [], fractional_fees: [] },
      ...state.lie.token,
    };
  };
  return {
    token: slot(TOKEN),
    balanceOf: async (who) => (await ask("balanceOf", slot(TOKEN), who))[0],
    /** The account allows the token, without a command of ours. */
    async associate(who) {
      const { result } = await chain.rpc("eth_accounts");
      await chain.rpc("eth_sendTransaction", [{ from: result.at(-1), to: slot(0x167), data: abi.encodeFunctionData("associate", [slot(TOKEN), who]) }]);
    },
  };
}

/**
 * What somebody's wallet and the mirror node need from the local chain, for the website's tests.
 * @param addresses entity (0.0.12345) => address, for everybody who takes part
 */
export function openEvm({ chain, net }, token, addresses) {
  const hex = async (to, data, from) => {
    const { result, error } = await chain.rpc("eth_call", [{ from, to, data }, "latest"]);
    return { result, refusal: error && (error.data ?? "0x") };
  };
  const erc20 = new Interface(["function balanceOf(address) view returns (uint256)", "function allowance(address, address) view returns (uint256)", "function approve(address, uint256)"]);
  const number = async (name, ...args) => Number((await hex(token.address, erc20.encodeFunctionData(name, args.map((a) => addresses[a])))).result);
  net.state.evm = {
    now: async () => `${Number((await chain.rpc("eth_getBlockByNumber", ["latest", false])).result.timestamp)}.000000001`,
    read: ({ from, to, data }) => hex(to, data, from),
    async send(payer, entity, { allow, amount, data, gas = 1_000_000 }) {
      const call = { from: addresses[payer], to: addresses[entity], gas: toQuantity(gas), data: data ?? erc20.encodeFunctionData("approve", [addresses[allow], amount]) };
      const { result, error } = await chain.rpc("eth_sendTransaction", [call]);
      if (error) throw new Error(`the local chain did not take it: ${error.message}`);
      for (;;) {
        const { result: receipt } = await chain.rpc("eth_getTransactionReceipt", [result]); // null until it is in a block
        if (receipt) return Number(receipt.status) === 1;
      }
    },
    holds: async (account, id) => (id === token.id ? [{ token_id: id, balance: await number("balanceOf", account) }].filter((t) => t.balance) : []),
    allows: async (account, id, spender) => (id === token.id ? [{ owner: account, spender, token_id: id, amount: await number("allowance", account, spender) }].filter((a) => a.amount) : []),
  };
}

export async function harness() {
  const dir = mkdtempSync(join(tmpdir(), "hashprove-cli-"));
  const wallet = new Wallet(DEV_KEY);
  writeFileSync(join(dir, "key.json"), wallet.encryptSync(PASSWORD, { scrypt: { N: 1024 } }));
  writeFileSync(join(dir, "password"), PASSWORD + "\n");
  const publicKey = wallet.signingKey.compressedPublicKey.slice(2);
  const net = await fakeHedera({ publicKey, address: wallet.address });
  const chain = await startChain();
  const relay = chain && (await startRelay(chain));
  if (chain) net.state.findContract = listContracts(chain, net.state);
  const env = { PATH: process.env.PATH, HOME: dir, HASHPROVE_MIRROR: net.mirror, HASHPROVE_NODE: net.node, HASHPROVE_RPC: relay?.url ?? "http://127.0.0.1:1" };

  let cli = CLI;
  /** Runs a command. Returns its exit code and output. */
  const run = (...args) =>
    new Promise((done) => {
      execFile(process.execPath, [cli, ...args], { cwd: dir, env, timeout: 240_000 }, (e, stdout, stderr) =>
        done({ code: e ? e.code : 0, out: stdout + stderr, stdout, stderr, last: stdout.trim().split("\n").at(-1) }),
      );
    });
  return {
    dir,
    net,
    env,
    chain,
    relay,
    run,
    address: wallet.address,
    addTokenService: () => addTokenService(chain, net.state),
    /** From here on, the commands come from a copy of this package in which a contract's code is changed. */
    changeCode(name, change) {
      const copy = join(dir, "package");
      for (const part of ["src", "artifacts", "assets", "fixtures", "vendor", "package.json"]) cpSync(join(ROOT, part), join(copy, part), { recursive: true, dereference: true });
      symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
      const file = join(copy, `artifacts/${name}.json`);
      const artifact = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...artifact, bytecode: change(artifact.bytecode) }));
      cli = join(copy, "src/cli.js");
    },
    otherNetwork: () => fakeHedera({ publicKey, address: wallet.address }),
    sign: (key = "key.json") => ["--network", "local", "--keystore", join(dir, key), "--password-file", join(dir, "password")],
    /** A keystore for another of the local chain's accounts. */
    addKey(name, key) {
      writeFileSync(join(dir, name), new Wallet(key).encryptSync(PASSWORD, { scrypt: { N: 1024 } }));
    },
    async ok(...args) {
      const r = await run(...args);
      assert.equal(r.code, 0, `hashprove ${args.join(" ")}\n${r.out}`);
      return r;
    },
    async fails(code, pattern, ...args) {
      const r = await run(...args);
      assert.equal(r.code, code, `hashprove ${args.join(" ")}\n${r.out}`);
      assert.match(r.last, pattern);
      return r;
    },
    /** One failing test must not fail the next. */
    reset() {
      Object.assign(net.state, { lie: {}, poor: false, refuse: null, refuseAfter: 0, loseAnswers: 0 });
      if (relay) relay.hook = null;
    },
    close() {
      relay?.stop();
      chain?.stop();
      net.close();
    },
  };
}
