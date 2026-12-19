// What the pages ask Hedera's public mirror node. Nothing here can spend or change anything.

/** What every log of HashProve says about itself. */
export const MEMO = "hashprove:1";
const FIRST_DAY = 1_797_638_400; // 2026-12-19. No log of HashProve is older
/** Dollars for a new log and for a seal: about, and at most. The same as in ../../src/ledger.js. */
export const PRICES = { log: [0.02, 0.1], seal: [0.0008, 0.01] };

export function openMirror(network) {
  const base = `https://${network}.mirrornode.hedera.com`;

  /** Null: there is no such thing. `refused` gets to see the answer if the server did not like the question. `tries`: how often to ask. */
  async function read(path, { refused, tries = 1, ...how } = {}) {
    let res;
    try {
      res = await fetch(`${base}${path}`, { ...how, signal: AbortSignal.timeout(15_000) });
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
      if (refused && res.status === 400) return refused(await res.json());
    } catch {}
    if (tries > 1 && res?.status >= 500) {
      await new Promise((done) => setTimeout(done, 500));
      return read(path, { refused, tries: tries - 1, ...how });
    }
    const message = `Hedera’s public server did not answer${res ? ` (${res.status})` : ""}. Try again in a minute.`;
    throw Object.assign(new Error(message), { unclear: true });
  }

  /** Whether a topic is how `makeLog` leaves it: nobody but this account can write to it, change it, delete it or put a price on it. */
  async function isLogOf(account, topic) {
    const t = await read(`/api/v1/topics/${topic}`);
    const priced = t?.custom_fees?.fixed_fees?.length || t?.fee_schedule_key;
    return t?.memo === MEMO && !t.admin_key && !t.deleted && !priced && t.submit_key?.key === account.key.key;
  }

  return {
    async account(id) {
      const found = await read(`/api/v1/accounts/${id}?transactions=false`);
      const gone = !found?.key || found.deleted;
      if (gone) throw Object.assign(new Error(`Hedera’s ${network === "mainnet" ? "main" : "test"} network has no account ${id}.`), { gone });
      const { key, balance, evm_address: address, created_timestamp: since } = found;
      return { id, key, address, tinybars: balance?.balance ?? 0, since: Number(since ?? 0) };
    },

    /** What a dollar is in tinybars. */
    async tinybars() {
      const rate = (await read("/api/v1/network/exchangerate"))?.current_rate;
      const dollars = rate?.cent_equivalent / rate?.hbar_equivalent / 100;
      if (!(dollars > 0)) throw new Error("Hedera’s public server does not say what HBAR costs. Try again in a minute.");
      return 1e8 / dollars;
    },

    /** Hedera's own time, in seconds, and up to a few seconds late. The clock of a phone can be wrong. */
    now: async () => Math.floor(Number((await read("/api/v1/blocks?limit=1&order=desc")).blocks[0].timestamp.to)),

    /** The nodes with the lowest numbers: every wallet knows them, because they have been there the longest. */
    nodes: async () => (await read("/api/v1/network/nodes?limit=5&order=asc")).nodes.map((n) => n.node_account_id),

    /**
     * What a contract answers, as hex digits. Nothing gets signed, sent or paid. The server runs the contract for this, and gives up on
     * about 3 in 100 questions after 10 seconds, so this asks up to three times.
     * @param from what the contract would say to this account. If it refuses, the error has `data`, which says why
     */
    async call(to, data, from) {
      const body = JSON.stringify({ block: "latest", to, data, ...(from && { from }) });
      const refused = (answer) => ({ data: answer._status?.messages?.[0]?.data ?? "0x" });
      const answer = await read("/api/v1/contracts/call", { method: "POST", headers: { "content-type": "application/json" }, body, refused, tries: 3 });
      if (answer?.data) throw Object.assign(new Error("The contract refuses it."), { data: answer.data });
      if (!(from ? /^0x/ : /^0x([\da-f]{64})+$/i).test(answer?.result)) throw Object.assign(new Error("Hedera’s public server does not find the contract."), { unclear: true });
      return answer.result;
    },

    /** How much of a token there is, in its smallest units. */
    minted: async (token) => BigInt((await read(`/api/v1/tokens/${token}`))?.total_supply ?? 0),

    /** How much of a token an account has, and how much of that it lets another account take. */
    holds: async (id, token) => BigInt((await read(`/api/v1/accounts/${id}/tokens?token.id=${token}`))?.tokens?.[0]?.balance ?? 0),
    async allows(id, token, spender) {
      const found = await read(`/api/v1/accounts/${id}/allowances/tokens?spender.id=${spender}&token.id=${token}`);
      return BigInt(found?.allowances?.[0]?.amount ?? 0);
    },

    /** The account's own log: the one that this browser remembers, or else the newest one that Hedera shows. */
    async findLog(account, remembered) {
      if (remembered && (await isLogOf(account, remembered))) return remembered;
      let path = `/api/v1/transactions?account.id=${account.id}&transactiontype=CONSENSUSCREATETOPIC&result=success&limit=25&order=desc`;
      for (let page = 0; path && page < 50; page++) {
        const { transactions, links } = await read(path);
        for (const t of transactions) if (t.entity_id && (await isLogOf(account, t.entity_id))) return t.entity_id;
        // One page covers 60 days at most, so an empty one is not the end.
        const before = Number(/timestamp=lte?:(\d+)/.exec(links?.next ?? "")?.[1] ?? 0);
        path = before > Math.max(FIRST_DAY, account.since) && links.next.startsWith("/api/v1/transactions?") ? links.next : null;
      }
      return null;
    },

    /** What became of a transaction: where it stands, or why Hedera refused it. Null: Hedera does not have it yet. */
    async outcome(id) {
      const all = ((await read(`/api/v1/transactions/${id}`))?.transactions ?? []).filter((t) => !t.nonce && !t.scheduled);
      const t = all.find(({ result }) => result === "SUCCESS") ?? all[0];
      return t ? { refused: t.result === "SUCCESS" ? null : t.result, entity: t.entity_id, timestamp: t.consensus_timestamp } : null;
    },

    /** The number of the message that came in at this time. Null: not shown yet. */
    async sequence(topic, timestamp) {
      const m = await read(`/api/v1/topics/messages/${timestamp}`);
      if (m && m.topic_id !== topic) throw new Error("Hedera shows this seal in another log than yours.");
      return m?.sequence_number ?? null;
    },
  };
}
