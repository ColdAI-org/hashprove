// How the page shows the seal of a text.
import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.document = { querySelector: () => null, createElement: () => ({ append() {} }) };
const { showSeal } = await import("../client/words.js");
const shown = (network, more) => {
  let said;
  const line = { show: (state, why, groups, word) => (said = { state, why, word, groups }) };
  showSeal(line, { text: "Yes.", timestamp: "1800000000.000000001", network, topic: "0.0.5001", sequence: 7, ...more }, "");
  return said;
};

test("the page links to the seal on HashScan, in another tab, as this one can hold a receipt that nobody has saved", () => {
  const hashscan = "https://hashscan.io/mainnet/transaction/1800000000.000000001";
  const links = (more) => shown("mainnet", more).groups.flat(3).filter((e) => e.href);
  assert.deepEqual(links({ hashscan }).map((a) => [a.href, a.target, a.rel]), [[hashscan, "_blank", "noopener noreferrer"]]);
  assert.deepEqual(links({}), []);
});

test("a seal on a network for tries never looks like a pass", () => {
  const { state, why, word } = shown("mainnet");
  assert.deepEqual([state, word], ["passed", "Unchanged"]);
  assert.match(why, /^Since 15 January 2027/);
  for (const network of ["testnet", "local"]) {
    const { state, why, word } = shown(network);
    assert.deepEqual([state, word.toLowerCase()], ["close", `${network} only`]);
    assert.match(why, /^A network for tries, which is reset from time to time\. /);
  }
});
