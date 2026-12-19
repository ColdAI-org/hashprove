// Runs Succinct's own SP1 verifier on this computer. No network, and nobody to trust but that code.
import { readFileSync } from "node:fs";
import { Interface, getBytes } from "ethers";
import VERIFIER from "../artifacts/SP1Verifier.json" with { type: "json" };
import { sha256 } from "./util.js";

/** The verifier that Succinct runs for SP1 v6.1.0 Groth16 proofs, e.g. 0xb69f2584CBcFf99a58C4e7002E8b89Af54a6f4e2 on Ethereum. */
export const SP1_RUNTIME_SHA256 = "7cde81642f1be1b21970c2cbfe19635d038cb0a33a124db71e3cee3acc96a781";
const SP1 = new Interface(["function verifyProof(bytes32 programVKey, bytes publicValues, bytes proofBytes) view"]);

export const artifact = (name) =>
  JSON.parse(readFileSync(new URL(`../artifacts/${name}.json`, import.meta.url), "utf8"));

export async function newEvm() {
  const [{ createEVM }, { Common, Hardfork, Mainnet }, { Account, createAddressFromString }] = await Promise.all([
    import("@ethereumjs/evm"),
    import("@ethereumjs/common"),
    import("@ethereumjs/util"),
  ]);
  const evm = await createEVM({ common: new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }) });
  return { evm, addressOf: createAddressFromString, Account };
}

/** The verifier as it stands on a chain. */
async function build() {
  const { evm } = await newEvm();
  const { returnValue } = await evm.runCode({ code: getBytes(VERIFIER.bytecode), gasLimit: 10_000_000n });
  // A call to an address without code succeeds, and would pass every proof. So know the code before running it.
  if (sha256(returnValue).toString("hex") !== SP1_RUNTIME_SHA256) {
    throw new Error("artifacts/SP1Verifier.json is not Succinct's SP1 v6.1.0 verifier");
  }
  return returnValue;
}

let code;
/** Whether `program` really printed this bundle's public values. */
export async function proofHolds(program, { publicValues, proof }) {
  const verifier = await (code ??= build());
  const { evm, addressOf } = await newEvm(); // a new one for each check, because two at once in one break each other
  const to = addressOf("0x00000000000000000000000000000000000051b1");
  await evm.stateManager.putCode(to, verifier);
  const accepts = async (values) => {
    const data = getBytes(SP1.encodeFunctionData("verifyProof", ["0x" + program, values, proof]));
    const { execResult } = await evm.runCall({ to, data, gasLimit: 2_000_000n });
    return execResult.exceptionError === undefined;
  };
  if (!(await accepts(publicValues))) return false;
  // The same proof must fail for other public values, or this verifier says yes to anything.
  const other = Buffer.from(publicValues);
  other[127] ^= 1;
  if (await accepts(other)) throw new Error("the proof verifier accepts anything: do not use it");
  return true;
}
