// Writes artifacts/*.json, which the command line deploys and runs, from forge's output.
// node scripts/artifacts.mjs [--sp1 PATH/TO/SP1Verifier.json]
// --sp1 takes forge's output of succinctlabs/sp1-contracts v6.1.0 (FOUNDRY_PROFILE=deploy forge build). Built there,
// and not here, the verifier has the very bytes that Succinct runs on other chains: solc puts source paths into them.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const sha = (hex) => createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex");
const root = new URL("..", import.meta.url);
function write(name, path) {
  const a = JSON.parse(readFileSync(path));
  const out = { contractName: name, solc: a.metadata?.compiler.version, abi: a.abi, bytecode: a.bytecode.object };
  // Immutables are zeros in forge's runtime code, so only the verifier's hash compares with a chain's code.
  out.runtimeSha256 = sha(a.deployedBytecode.object);
  writeFileSync(new URL(`artifacts/${name}.json`, root), JSON.stringify(out, null, 1) + "\n");
  console.log(name, out.runtimeSha256);
}
for (const n of ["HashProve", "FlashProveZKVerifier", "AntsMine", "AntsVote", "Probe"]) write(n, new URL(`out/${n}.sol/${n}.json`, root));
const i = process.argv.indexOf("--sp1");
if (i > 0) write("SP1Verifier", process.argv[i + 1]);
