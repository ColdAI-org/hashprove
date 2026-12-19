// Makes plans.json from Anthropic's list: node plans.mjs PATH/TO/proved/programs.sums > plans.json
import { readFileSync } from "node:fs";

const plans = new Map();
for (const line of readFileSync(process.argv[2], "utf8").trimEnd().split("\n")) {
  if (line.startsWith("#")) continue;
  const m = /^([0-9a-f]{64}) plan (\S+) (\S+) [0-9a-f]{64}(\.[0-9a-f]{64})?$/.exec(line);
  if (!m) throw new Error(`not a line of programs.sums: ${line}`);
  const [, digest, name, room, twin] = m;
  if (twin) continue; // it compares two commitments, and checks no batch
  if (plans.has(digest)) throw new Error(`a plan is listed twice: ${digest}`);
  plans.set(digest, { name, ...(room !== "-" && { room }), ...(name === "stored" && { toy: true }) });
}
console.log(`{\n${[...plans].map(([digest, plan]) => ` "${digest}": ${JSON.stringify(plan)}`).join(",\n")}\n}`);
