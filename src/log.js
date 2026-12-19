// Seals texts from the signer's own account. They go to a log that only its key can write to. The first text makes the log,
// and a small file on this computer remembers it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { listed, network, topicRules } from "./hedera.js";
import { SETTINGS, unlock } from "./keystore.js";
import { openLedger } from "./ledger.js";
import { createSealer } from "./service.js";
import { parseTextReceipt, prepareText, textReceipt } from "./text.js";

const fileOf = (net, ledger) => join(SETTINGS, `${net.name}-${ledger.account}.log`);

/** The log that this computer remembers, or nothing if it is not there, or not how `makeLog` leaves it. */
export async function findLog(net, ledger) {
  let topic;
  try {
    topic = readFileSync(fileOf(net, ledger), "utf8").trim();
  } catch {
    return undefined;
  }
  const rules = await topicRules(net, topic);
  return rules?.permanent && !rules.priced && rules.writer === ledger.publicKey ? topic : undefined;
}

export async function makeLog(net, ledger) {
  const topic = await ledger.createTopic("hashprove:1");
  const file = fileOf(net, ledger);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${topic}\n`);
  await listed(net, `topics/${topic}`);
  return topic;
}

/** A function from a text's leaf to where its seal stands. `timing`: how long it waits for company, as in `createSealer`. */
export function sealInto(ledger, net, topic, timing) {
  const seal = createSealer({ write: (message) => ledger.submit(topic, message), ...timing });
  return async (leaf) => ({ network: net.name, topic, ...(await seal(leaf)) });
}

/**
 * Seals for a program that runs on, such as an MCP server. It needs the key only once there is a text. Then it keeps the
 * key in memory. It writes one message every 10 seconds at most, so an agent that runs wild cannot spend much either.
 */
export function createOwnSealer(o) {
  const net = network(o.network);
  let opened;
  async function open() {
    const ledger = await openLedger(net, await unlock(o));
    try {
      const topic = (await findLog(net, ledger)) ?? (await makeLog(net, ledger));
      return { ledger, seal: sealInto(ledger, net, topic) };
    } catch (e) {
      ledger.close();
      throw e;
    }
  }
  return {
    /** Takes a text, and returns its receipt. */
    async seal(text) {
      const kept = prepareText(text);
      opened ??= open();
      const { seal } = await opened.catch((e) => {
        opened = undefined; // somebody may pay HBAR in, and then it has to work
        throw e;
      });
      const bytes = textReceipt(kept, await seal(kept.leaf));
      parseTextReceipt(bytes);
      return bytes;
    },
    close: () => opened?.then(({ ledger }) => ledger.close(), () => {}),
  };
}
