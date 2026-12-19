// How the page shows the seal of a text.
import assert from "node:assert/strict";
import { test } from "node:test";

test("a seal on a network for tries never looks like a pass", async () => {
  globalThis.document = { querySelector: () => null, createElement: () => ({ append() {} }) };
  const { showSeal } = await import("../client/words.js");
  const shown = (network) => {
    let said;
    const line = { show: (state, why, groups, word) => (said = { state, why, word }) };
    showSeal(line, { text: "Yes.", timestamp: "1800000000.000000001", network, topic: "0.0.5001", sequence: 7 }, "");
    return said;
  };
  const { state, why, word } = shown("mainnet");
  assert.deepEqual([state, word], ["passed", "Unchanged"]);
  assert.match(why, /^Since 15 January 2027/);
  for (const network of ["testnet", "local"]) {
    const { state, why, word } = shown(network);
    assert.deepEqual([state, word.toLowerCase()], ["close", `${network} only`]);
    assert.match(why, /^A network for tries, which is reset from time to time\. /);
  }
});
