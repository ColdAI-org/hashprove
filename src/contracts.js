// The contracts, through a JSON-RPC relay: deploy them, prove that a deployment is this code, register and settle.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Contract, ContractFactory, FetchRequest, JsonRpcProvider, Transaction, getAddress, getBytes, getCreateAddress, isAddress } from "ethers";
import { hostOf, listed, read } from "./hedera.js";
import { parseBundle } from "./bundle.js";
import { SP1_RUNTIME_SHA256, artifact, newEvm } from "./verify.js";
import { Problem, reject, sha256, sleep, stop } from "./util.js";

const MOST_GAS = 5_000_000n; // for all three contracts. They take about 3.5 million, and so does the mine.
const WEIBARS = 10n ** 10n; // in a tinybar: a relay counts HBAR with 18 decimals, and contracts see 8 of them
export const STATUS = [
  "Accepted",
  "UnknownModel",
  "RevokedModel",
  "TaskAlreadySettled",
  "ProofAlreadySettled",
  "MalformedBundle",
  "WrongCommitment",
  "VerdictNotAccepted",
  "CallFailed",
  "DigestMismatch",
  "ProofRejected",
];

/**
 * Hedera's relay gives up on a question after 10 seconds, and then says that the contract reverted, with FAIL_INVALID and no
 * data. The contract said nothing at all, so this asks again. It happens about once in 100 questions.
 */
class Relay extends JsonRpcProvider {
  async _send(payload) {
    for (let tries = 1; ; tries++) {
      const answers = await super._send(payload);
      const stalled = answers.some((a) => /\bFAIL_INVALID\b/.test(a.error?.message) && !(a.error.data?.length > 2));
      if (!stalled || payload.method === "eth_sendRawTransaction") return answers; // `deliver` sends again by itself
      if (tries === 4) stop(`${hostOf(this._getConnection().url)} got no answer from Hedera in time: try again in a minute`);
      await sleep(500);
    }
  }
}

export async function openChain(net, wallet) {
  const relay = new FetchRequest(net.rpc);
  relay.timeout = 20_000;
  const provider = new Relay(relay, net.chainId, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
  const call = async (method) => {
    try {
      return BigInt(await provider.send(method, []));
    } catch (e) {
      return stop(`could not reach ${new URL(net.rpc).host}: ${e.shortMessage ?? e.message}`);
    }
  };
  if ((await call("eth_chainId")) !== BigInt(net.chainId)) stop(`${net.rpc} is not ${net.name}`);
  const gasPrice = await call("eth_gasPrice");
  const rate = (await read(net, "/api/v1/network/exchangerate"))?.current_rate;
  const dollarsPerHbar = rate?.cent_equivalent / rate?.hbar_equivalent / 100;
  if (wallet && !(dollarsPerHbar > 0)) stop("the mirror node gave no exchange rate");
  return {
    net,
    provider,
    signer: wallet?.connect(provider),
    fees: { maxFeePerGas: (gasPrice * 12n) / 10n, maxPriorityFeePerGas: 0n },
    dollars: (gas) => (Number(BigInt(gas) * gasPrice) / 1e18) * dollarsPerHbar,
    tinybars: (dollars) => BigInt(Math.ceil((dollars / dollarsPerHbar) * 1e8)),
    close: () => provider.destroy(),
  };
}

/** What gas costs in dollars: about, and at most. From then on, nothing is signed that takes more gas than `most`. */
export const gas = (about, most) => (chain) => {
  chain.gasLeft = BigInt(most);
  return [chain.dollars(about), chain.dollars(most) * 1.2];
};
export const deployPrice = gas(3_500_000, MOST_GAS);

const factory = (name, signer) => {
  const { abi, bytecode } = artifact(name);
  return new ContractFactory(abi, bytecode, signer);
};

/**
 * The code that a constructor leaves at `address`, worked out on this computer, and the code of the contracts in
 * `made`, which it creates on the way. `existing`: the code of other contracts that it looks at.
 */
export async function runtimeOf(name, address, args, { existing = {}, time = 0, made = [] } = {}) {
  const { evm, addressOf, Account } = await newEvm();
  for (const [other, code] of Object.entries(existing)) await evm.stateManager.putCode(addressOf(other), getBytes(code));
  const { data } = await factory(name).getDeployTransaction(...args);
  const to = addressOf(address);
  await evm.stateManager.putAccount(to, new Account(1n)); // the nonce of every new contract
  await evm.stateManager.putCode(to, getBytes(data)); // called there, creation code returns what would stay
  const block = { header: { number: 1n, timestamp: BigInt(time), gasLimit: 30_000_000n, difficulty: 0n, coinbase: addressOf("0x" + "0".repeat(40)), prevRandao: new Uint8Array(32) } };
  const { execResult } = await evm.runCall({ to, gasLimit: 10_000_000n, block });
  if (execResult.exceptionError) throw new Error(`the constructor of ${name} failed: ${execResult.exceptionError.error}`);
  const codes = [execResult.returnValue];
  for (const other of made) codes.push(await evm.stateManager.getCode(addressOf(other)));
  return codes.map((code) => "0x" + Buffer.from(code).toString("hex"));
}

/** Whether a key is the contract itself: protobuf field 1 (contractID) with field 3 (contractNum). */
export function isContractKey(key, contractId) {
  let number = BigInt(String(contractId).split(".")[2]);
  const varint = [];
  do varint.push(Number(number & 127n) | (number > 127n ? 128 : 0));
  while ((number >>= 7n));
  return key?._type === "ProtobufEncoded" && key.key === Buffer.from([0x0a, varint.length + 1, 0x18, ...varint]).toString("hex");
}

const ABOUT = (c) => [c.contract_id, c.admin_key, c.deleted, c.bytecode, c.runtime_bytecode];

/**
 * Whether the contract at `address` is this package's `name`: the same code, as the relay and the mirror nodes show it,
 * created by the same code with the same arguments, and with no key that could delete it. The running code alone would
 * not do: a constructor can plant entries that the contract itself would never write, such as a model under an ID that
 * is not its own.
 */
export async function sameContract({ net, provider }, name, address, args = [], around = {}) {
  const at = [address, ...(around.made ?? [])];
  const codes = await Promise.all(at.map((a) => provider.getCode(a)));
  const ours = await runtimeOf(name, address, args, around);
  const other = `the ${name} at ${address} is not the code of this package. If another version of hashprove deployed it, use that version`;
  if (String(codes) !== String(ours)) reject(other);
  const [code] = codes;
  const c = (await read(net, `/api/v1/contracts/${address}`, ABOUT)) ?? stop(`the mirror node does not know ${address} yet: try again`);
  if (!c.runtime_bytecode) stop(`the mirror node does not show the code at ${address}: ask another one with --mirror`);
  if (String(c.runtime_bytecode).toLowerCase() !== code) reject(other);
  if (c.deleted) reject(`${address} was deleted`);
  if (c.admin_key !== null && !isContractKey(c.admin_key, c.contract_id)) reject(`${address} has an admin key: somebody can delete it`);
  const { data } = await factory(name).getDeployTransaction(...args);
  if (String(c.bytecode).toLowerCase() !== data) {
    reject(`the ${name} at ${address} was created by other code than this package's, so its storage may hold planted entries`);
  }
  return { code, id: c.contract_id };
}

/**
 * Follows a HashProve address to all the code behind it, and compares every byte with this package's build.
 * Then has the deployed verifier judge a real proof, and the same proof with one bit changed.
 */
export async function verifyDeployment(chain, address) {
  const { provider } = chain;
  const at = { HashProve: isAddress(address) ? getAddress(address) : stop(`not a contract address: ${address}`) };
  try {
    at.FlashProveZKVerifier = await new Contract(at.HashProve, artifact("HashProve").abi, provider).proofVerifier();
    at.SP1Verifier = await new Contract(at.FlashProveZKVerifier, artifact("FlashProveZKVerifier").abi, provider).sp1Verifier();
  } catch (e) {
    if (!["CALL_EXCEPTION", "BAD_DATA"].includes(e.code)) throw e;
    reject(`${address} is not a HashProve contract`);
  }
  const verifier = at.FlashProveZKVerifier;
  const sp1 = await sameContract(chain, "SP1Verifier", at.SP1Verifier);
  if (sha256(getBytes(sp1.code)).toString("hex") !== SP1_RUNTIME_SHA256) throw new Error("artifacts/SP1Verifier.json was changed");
  const { code } = await sameContract(chain, "FlashProveZKVerifier", verifier, [at.SP1Verifier]);
  await sameContract(chain, "HashProve", at.HashProve, [verifier], { existing: { [verifier]: code } });

  const { vkey } = JSON.parse(readFileSync(new URL("../fixtures/full-size/summary.json", import.meta.url), "utf8"));
  const real = parseBundle(readFileSync(new URL("../fixtures/full-size/bundle.bin", import.meta.url)));
  const changed = Buffer.from(real.abi);
  changed[0x100 + 355] ^= 1;
  const judge = new Contract(verifier, artifact("FlashProveZKVerifier").abi, provider);
  const says = (bundle) => judge.verify("0x" + real.input, "0x" + real.output, vkey, bundle, { gasLimit: 14_000_000n });
  if ((await says(real.abi)) !== true) reject("the deployed verifier refuses a valid proof");
  if ((await says(changed)) !== false) reject("the deployed verifier accepts a broken proof");
  return at;
}

/** Replaces a file in one step, and has it on the disk before anything else happens. */
export function replaceFile(path, text, mode) {
  writeFileSync(`${path}.new`, text, { mode, flush: true });
  renameSync(`${path}.new`, path);
}

/** What has been deployed where, kept on disk after every step, so that a run that broke off can go on. */
export function deployments(net, path) {
  let done = { network: net.name, chainId: net.chainId, contracts: {} };
  try {
    done = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") stop(`${path} is damaged: ${e.message}`);
  }
  if (done.chainId !== net.chainId) stop(`${path} is about another network`);
  const save = () => {
    mkdirSync(dirname(path), { recursive: true });
    replaceFile(path, JSON.stringify(done, null, 2) + "\n");
  };
  return { done, save, at: (name) => done.contracts[name]?.address };
}

/** Signs a transaction here. `what` and `iface`: what it does, and the contract whose errors it can end in. */
async function sign(chain, what, iface, tx) {
  const { net, signer, provider, fees } = chain;
  let estimate;
  try {
    estimate = await provider.estimateGas({ ...tx, from: signer.address });
  } catch (e) {
    if (e.code !== "CALL_EXCEPTION") throw e;
    const refusal = e.revert ?? (e.data?.length >= 10 ? iface.parseError(e.data) : null);
    const reason = refusal ? refusal.name + (refusal.args.length ? `(${refusal.args.join(", ")})` : "") : e.shortMessage;
    throw Object.assign(new Problem(`${net.name} refused ${what}: ${reason}`), { refusal });
  }
  if (estimate > chain.gasLeft) stop(`${what} would take ${estimate} gas, which is more than planned: nothing was sent for it`);
  const roomy = (estimate * 12n) / 10n;
  const gasLimit = roomy < chain.gasLeft ? roomy : chain.gasLeft;
  chain.gasLeft -= gasLimit;
  // Counted here, because a relay can be a few seconds behind its own answers.
  chain.nonce ??= await provider.getTransactionCount(signer.address, "latest");
  const signed = await signer.signTransaction({ ...tx, ...fees, type: 2, chainId: net.chainId, gasLimit, nonce: chain.nonce++ });
  return Transaction.from(signed);
}

/**
 * Sends a signed transaction, and the same bytes again every now and then, until its receipt is there. They can take
 * effect only once, so an answer that gets lost does no harm. Without `send`, it only looks for the receipt.
 */
async function deliver({ provider }, tx, send = true) {
  let trouble = "";
  for (let tries = send ? 40 : 5; tries > 0; tries--) {
    if (send && tries % 10 === 0) {
      await provider.send("eth_sendRawTransaction", [tx.serialized]).catch((e) => {
        const answer = e.code !== "SERVER_ERROR" && (e.info?.error ?? e.error);
        trouble = `. ${answer?.message ?? e.shortMessage ?? e.code}`;
        if (answer) tries = Math.min(tries, 9); // the relay took it before, or will not take it: no use in asking for long
      });
    }
    const receipt = await provider.getTransactionReceipt(tx.hash).catch(() => null);
    if (receipt) return { receipt };
    await sleep(1500);
  }
  return { trouble };
}

/**
 * Deploys what is not there yet. `steps`: [name, () => constructor arguments, tinybars to send along, check of the new
 * address]. What is signed is on disk before it is sent. If a run breaks off, the next one sends the same bytes again,
 * and signs anew only for the same nonce or after somebody else has used it. So nothing is ever deployed twice.
 */
export async function deploy(chain, { done, save }, steps, say) {
  const { provider } = chain;
  chain.gasLeft ??= MOST_GAS;
  const drop = (name) => (delete done.contracts[name], save());
  for (const [name, args, tinybars = 0n, check] of steps) {
    const entry = done.contracts[name];
    if (entry?.address) {
      say(`${name}: already at ${entry.address}`);
      continue;
    }
    const made = factory(name);
    const { data } = await made.getDeployTransaction(...args());
    let tx = entry && Transaction.from(entry.signed);
    const same = tx?.data === data;
    let { receipt, trouble } = tx ? await deliver(chain, tx, same) : {};
    const late = () => stop(`the ${name} sent earlier (${tx.hash}) is not settled yet: try again in a minute${trouble}`);
    if (!receipt) {
      if (same && (await provider.getTransactionCount(tx.from, "latest")) <= tx.nonce) late();
      tx = await sign(chain, name, made.interface, { data, value: tinybars * WEIBARS });
      done.contracts[name] = { transaction: tx.hash, signed: tx.serialized };
      save();
      ({ receipt, trouble } = await deliver(chain, tx));
      if (!receipt) late();
    }
    if (!receipt.status) {
      drop(name);
      stop(`${name} was not deployed: its transaction ${tx.hash} was reverted`);
    }
    const address = getCreateAddress(tx); // the relay's word is not needed for this
    try {
      await check?.(address);
    } catch (e) {
      if (e.rejected) drop(name);
      throw e;
    }
    done.contracts[name] = { transaction: tx.hash, address, gasUsed: Number(receipt.gasUsed) };
    save();
    say(`${name}: ${address} (${receipt.gasUsed} gas)`);
  }
}

/** The three contracts of HashProve. Each one is checked before the next is built on it. */
export function hashProveSteps(chain, at) {
  const step = (name, base) => {
    const args = () => (base ? [at(base)] : []);
    const check = async (address) => {
      await listed(chain.net, `contracts/${address}`);
      const existing = base && { [at(base)]: await chain.provider.getCode(at(base)) };
      await sameContract(chain, name, address, args(), { existing });
    };
    return [name, args, 0n, check];
  };
  return [step("SP1Verifier"), step("FlashProveZKVerifier", "SP1Verifier"), step("HashProve", "FlashProveZKVerifier")];
}

export const hashProve = (chain, address) => new Contract(getAddress(address), artifact("HashProve").abi, chain.signer ?? chain.provider);

/**
 * Sends a call to the contract, with `tinybars` if it costs any. Returns the transaction's hash, its receipt and the
 * contract's own events. Only a call that the contract reverts counts as refused.
 */
export async function transact(chain, contract, method, args, tinybars = 0n) {
  const { target: to, interface: iface } = contract;
  const { name } = chain.net;
  const tx = await sign(chain, method, iface, { to, data: iface.encodeFunctionData(method, args), value: tinybars * WEIBARS });
  const { receipt, trouble } = await deliver(chain, tx);
  if (!receipt) stop(`${name} gave no clear answer, so the ${method} may or may not be there. Look up transaction ${tx.hash}${trouble}`);
  if (!receipt.status) stop(`${name} refused ${method}: the contract reverted transaction ${tx.hash}`);
  const events = receipt.logs.filter((l) => getAddress(l.address) === getAddress(to)).map((l) => iface.parseLog(l));
  return { hash: tx.hash, receipt, events };
}
