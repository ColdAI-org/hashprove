// x402: an AI agent, or any other program, pays for a single request, with no sign-up. The answer 402 names the price. The
// caller signs a transfer for it and asks again. A payment processor (x402 calls it a facilitator) hands the transfer to
// Hedera and pays the network's fee. It can change neither the amount nor the receiver, because the caller signed both.
// https://github.com/x402-foundation/x402/blob/main/specs/schemes/exact/scheme_exact_hedera.md
import { endpoint, hbarPrice, hostOf, isNetwork, network, read } from "./hedera.js";
import { signTransfer } from "./ledger.js";
import { Problem, isEntityId, stop } from "./util.js";

const PROCESSORS = { mainnet: "https://api.blocky402.com", testnet: "https://api.testnet.blocky402.com" };
const USDC = { mainnet: "0.0.456858", testnet: "0.0.429274" };
const HBAR = "0.0.0"; // so x402 calls it
const MOST = 0.01; // dollars. Whatever a service asks for, this package never signs more for one request

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
function decode(text) {
  try {
    return Object(JSON.parse(Buffer.from(String(text), "base64").toString("utf8")));
  } catch {
    return {};
  }
}

/** No valid payment came with the request, or it fell through. The caller gets the bill, with this as the reason. */
export class Unpaid extends Problem {}

/** Whether a payment fits an offer. Hedera's exchange rate changes every hour, so a little less than right now will do. */
const fits = (paid, offer) =>
  ["scheme", "network", "asset", "payTo"].every((k) => paid?.[k] === offer[k]) &&
  typeof paid.amount === "string" &&
  /^\d{1,15}$/.test(paid.amount) &&
  paid.amount >= offer.amount * 0.9;

/**
 * What takes the money for the service.
 * @param o.payTo the account that gets it, such as 0.0.12345
 * @param o.price dollars for one request
 * @param o.processor the payment processor's address, if not the usual one
 */
export async function createTill({ net, payTo, price, processor }) {
  const url = processor ?? PROCESSORS[net.name] ?? stop(`say who settles payments on ${net.name}: --processor URL`);
  const base = endpoint(url, "the payment processor");
  const found = isEntityId(payTo) && (await read(net, `/api/v1/accounts/${payTo}?transactions=false`));
  if (!found || found.deleted) stop(`--paid-to takes an account on ${net.name}, such as 0.0.12345`);
  if (found.receiver_sig_required) stop(`${payTo} must sign for everything it receives, so nobody could pay it`);
  const usdc = USDC[net.name]; // an account can get only tokens that it has allowed
  const takesUsdc = usdc && (await read(net, `/api/v1/accounts/${payTo}/tokens?token.id=${usdc}`))?.tokens?.length > 0;

  async function ask(path, body) {
    const post = body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    const res = await fetch(base + path, { ...post, redirect: "error", signal: AbortSignal.timeout(30_000) });
    return Object(await res.json());
  }

  async function makeOffers() {
    const { kinds } = await ask("/supported");
    const ours = (k) => k?.x402Version === 2 && k.scheme === "exact" && k.network === `hedera:${net.name}`;
    const feePayer = Array.isArray(kinds) && kinds.find(ours)?.extra?.feePayer;
    if (!isEntityId(feePayer)) stop(`${hostOf(base)} settles no payments on ${net.name}`);
    const offer = (asset, amount) => ({
      ...{ scheme: "exact", network: `hedera:${net.name}`, amount: String(Math.ceil(amount)), asset, payTo },
      ...{ maxTimeoutSeconds: 120, extra: { feePayer } },
    });
    const hbar = offer(HBAR, (price / (await hbarPrice(net))) * 1e8);
    return takesUsdc ? [hbar, offer(usdc, price * 1e6)] : [hbar];
  }
  let offers = await makeOffers();
  const again = () => makeOffers().then((o) => (offers = o), () => {}); // if that fails, the last ones still do
  setInterval(again, 600_000).unref();

  const spent = new Set();
  /** Hedera takes a transfer only once. But a processor can say "done" twice for the same one. */
  function isNew(transaction) {
    if (typeof transaction !== "string" || !transaction || spent.has(transaction)) return false;
    spent.add(transaction);
    setTimeout(() => spent.delete(transaction), 600_000).unref(); // by then it has long expired
    return true;
  }

  return {
    currencies: takesUsdc ? "HBAR or USDC" : "HBAR",
    /** The token that the account should allow, because x402's own client pays in nothing else unless it is told to. */
    missing: takesUsdc ? undefined : usdc,

    /** The headers of an answer 402. */
    bill: (url, error) => ({
      "payment-required": encode({
        x402Version: 2,
        error,
        resource: { url, description: "Seals one text on Hedera", mimeType: "application/json" },
        accepts: offers,
      }),
    }),

    /**
     * Does the work, and takes the payment for it afterwards. So nobody pays for work that failed. Without a good payment
     * there is no work, and if the payment falls through in the end, the result stays here.
     */
    async charge(payment, work) {
      const paid = decode(payment);
      const offer = offers.find((o) => fits(paid.accepted, o));
      if (!offer) throw new Unpaid("this payment fits none of the offers");
      const terms = { x402Version: 2, paymentPayload: paid, paymentRequirements: { ...offer, amount: paid.accepted.amount } };
      const checked = await ask("/verify", terms);
      if (checked.isValid !== true) throw new Unpaid(`this payment is not valid: ${checked.invalidReason ?? "no reason given"}`);
      const result = await work();
      let settled;
      try {
        settled = await ask("/settle", terms);
      } catch {
        return { result, headers: {} }; // it may have gone through: then whoever paid should get something for it
      }
      if (settled.success !== true) throw new Unpaid(`the payment did not go through: ${settled.errorReason ?? "no reason given"}`);
      if (!isNew(settled.transaction)) throw new Unpaid("this payment was used before");
      return { result, headers: { "payment-response": encode(settled) } };
    },
  };
}

/** Reads a bill, and finds the offer in the wanted currency. Nothing is signed yet. */
export async function readBill(header, currency, mirrors) {
  const bill = decode(header);
  const simple = (a) => a?.scheme === "exact" && (a.extra?.assetTransferMethod ?? "cryptoTransfer") === "cryptoTransfer";
  const name = (a) => /^hedera:(\w+)$/.exec(a.network)?.[1];
  const wanted = (a) => a.asset === (currency === "hbar" ? HBAR : USDC[name(a)]);
  const offer = Array.isArray(bill.accepts) && bill.accepts.find((a) => simple(a) && isNetwork(name(a)) && wanted(a));
  if (!offer) stop(`the service takes no ${currency.toUpperCase()}`);
  const { payTo, amount, extra } = offer;
  const sound = isEntityId(payTo) && isEntityId(extra?.feePayer) && typeof amount === "string" && /^[1-9]\d{0,14}$/.test(amount);
  if (!sound) stop("the service's bill makes no sense");
  const net = network(name(offer), mirrors);
  const millionths = currency === "hbar" ? Math.round((amount / 100) * (await hbarPrice(net))) : Number(amount);
  const price = millionths / 1e6; // dollars
  if (price > MOST) stop(`the service asks for $${price}, and this tool pays one cent for a request at most`);
  return { net, offer, price, resource: bill.resource };
}

/** Signs the payment for a bill, as the header to ask again with. */
export async function signPayment({ net, offer, resource }, wallet) {
  const { payTo, amount, asset, extra } = offer;
  const token = asset === HBAR ? undefined : asset;
  const transaction = await signTransfer(net, wallet, { payTo, amount, token, feePayer: extra.feePayer });
  return encode({ x402Version: 2, resource, accepted: offer, payload: { transaction } });
}
