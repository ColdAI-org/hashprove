// Links to MoonPay's page for buying HBAR by card, with the visitor's account filled in. MoonPay wants them signed, and bound to
// the address of whoever opens them: https://dev.moonpay.com/widget/on-ramp/customization/ip-matching
// This is the only part of the site that runs on a server, and Cloudflare's free plan is enough for it. Without MoonPay's two keys
// it signs nothing. Then /fund shows the number to paste at MoonPay.
const ACCOUNT = /^0\.0\.[1-9]\d{0,14}$/;

async function hmac(secret, text) {
  const bytes = (string) => new TextEncoder().encode(string);
  const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(text)))));
}

export async function cardLink({ key, secret }, account, caller) {
  const fields = { apiKey: key, currencyCode: "hbar", walletAddress: account, allowedIpAddress: await hmac(secret, caller) };
  const query = "?" + Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return `https://buy.moonpay.com/${query}&signature=${encodeURIComponent(await hmac(secret, query))}`;
}

const reply = (status, body) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const keysOf = (env) => (env.MOONPAY_KEY && env.MOONPAY_SECRET ? { key: env.MOONPAY_KEY, secret: env.MOONPAY_SECRET } : null);

/** Whether it signs links. The page asks this first. */
export const onRequestGet = ({ env }) => reply(200, { card: Boolean(keysOf(env)) });

/** Takes { account }, and answers with { url }. With such links, other websites could have people pay a stranger. So none of them gets one. */
export async function onRequestPost({ request, env }) {
  const { headers, url } = request;
  const [keys, caller] = [keysOf(env), headers.get("cf-connecting-ip")];
  if (headers.get("origin") !== new URL(url).origin) return reply(403, { error: "only this website itself may ask for that" });
  if (!keys || !caller) return reply(503, { error: "this website makes no links to MoonPay at the moment" });
  const { account } = (await request.json().catch(() => null)) ?? {};
  if (typeof account !== "string" || !ACCOUNT.test(account)) return reply(400, { error: "this is no account number" });
  return reply(200, { url: await cardLink(keys, account, caller) });
}
