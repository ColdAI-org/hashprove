// The links to MoonPay: signed for one account and one visitor, and only for this website itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardLink, onRequestGet, onRequestPost } from "../functions/api/card.js";

// MoonPay's own example in Python gave this, for its example keys and the visitor 203.0.113.42.
const SIGNED =
  "https://buy.moonpay.com/?apiKey=pk_test_key&currencyCode=hbar&walletAddress=0.0.12345&allowedIpAddress=4cAg8xolD6uIPUr9ewtpGBF4WmHark%2FJSaZmFAa5s7E%3D&signature=wDgeSnu3RtavQZyocZzIRttPNlxpooYQNnOqUnpfsOo%3D";
const env = { MOONPAY_KEY: "pk_test_key", MOONPAY_SECRET: "sk_test_key" };

/** Asks as Cloudflare hands a request over: it adds the visitor's address by itself. */
async function ask(body, { origin = "https://hashprove.dev", ip = "203.0.113.42", keys = env } = {}) {
  const headers = { "content-type": "application/json", ...(origin && { origin }), ...(ip && { "cf-connecting-ip": ip }) };
  const request = new Request("https://hashprove.dev/api/card", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  const r = await onRequestPost({ request, env: keys });
  return [r.status, await r.json()];
}

test("a link is signed the way MoonPay's own example does it", async () => {
  assert.equal(await cardLink({ key: env.MOONPAY_KEY, secret: env.MOONPAY_SECRET }, "0.0.12345", "203.0.113.42"), SIGNED);
  assert.deepEqual(await ask({ account: "0.0.12345" }), [200, { url: SIGNED }]);
  const [, { url }] = await ask({ account: "0.0.12345" }, { ip: "203.0.113.43" });
  assert.notEqual(url, SIGNED, "for another visitor it is another link");
});

test("no other website gets a link, and nothing but an account number goes into one", async () => {
  for (const origin of ["https://elsewhere.example", "https://hashprove.dev.elsewhere.example", "http://hashprove.dev", "null", ""]) {
    assert.equal((await ask({ account: "0.0.12345" }, { origin }))[0], 403, origin);
  }
  for (const body of ["", "null", "[]", "{", {}, { account: 5 }, { account: ["0.0.5"] }, { account: "0.0.1&x=1" }, { account: "0.0.0" }, { account: "0.0.5 " }, { account: "0x" + "ab".repeat(20) }]) {
    assert.equal((await ask(body))[0], 400, JSON.stringify(body));
  }
});

test("without MoonPay's keys it signs nothing, and the page can ask for that first", async () => {
  const ready = async (keys) => (await onRequestGet({ env: keys })).json();
  assert.deepEqual(await ready(env), { card: true });
  for (const keys of [{}, { MOONPAY_KEY: "pk_test_key" }, { MOONPAY_SECRET: "sk_test_key" }]) {
    assert.deepEqual(await ready(keys), { card: false });
    assert.equal((await ask({ account: "0.0.12345" }, { keys }))[0], 503);
  }
  assert.equal((await ask({ account: "0.0.12345" }, { ip: "" }))[0], 503, "a link has to be bound to somebody");
});
