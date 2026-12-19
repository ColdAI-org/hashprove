// `hashprove serve`: seals texts for others over HTTP. The project itself runs none. A company can, so that its people seal
// from ChatGPT or Claude on the web, and then it pays for them. With --paid-to, every text gets paid for by whoever sends it.
import { createServer } from "node:http";
import { isIPv6 } from "node:net";
import { Readable } from "node:stream";
import { confirmMainnet, unlock } from "./keystore.js";
import { openLedger } from "./ledger.js";
import { sealInto } from "./log.js";
import { PUBLIC_MIRRORS, createHandler } from "./mcp.js";
import { createService } from "./service.js";
import { dollars, permanentLog, row, say, signing, tell } from "./terminal.js";
import { isEntityId, stop } from "./util.js";
import { createTill } from "./x402.js";

const EVERY = 10_000;
const PRICE = 0.001; // dollars for a text, if callers pay. A message costs less, even if it holds only one text
const COSTS = [0.0003, 0.0008]; // dollars for a message: on most days, and at the list price

/** Who calls, in the usual spelling. Behind a proxy, only the entry that the proxy itself added can be trusted. */
export function callerOf(req, behindProxy) {
  const told = behindProxy && String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim();
  const address = (told || req.socket.remoteAddress || "").replace(/^::ffff:(?=\d+\.)/i, "");
  return isIPv6(address) ? new URL(`http://[${address}]`).hostname.slice(1, -1) : address;
}

export async function serve(_, o) {
  const net = signing(o);
  if (!isEntityId(o.topic)) stop("--topic takes the log for the seals. Make one with: hashprove topic");
  const port = o.port ?? "8080";
  if (!/^\d{1,5}$/.test(port) || port > 65_535) stop("--port takes a whole number up to 65535");
  await permanentLog(net, o.topic);
  const payTo = o["paid-to"];
  if (o.processor && !payTo) stop("--processor is only for payments: say where they go with --paid-to 0.0.N");
  const till = payTo && (await createTill({ net, payTo, price: PRICE, processor: o.processor }));

  const ledger = await openLedger(net, await unlock(o));
  try {
    const [usual, most] = COSTS.map((cost) => (cost * 86_400_000) / EVERY);
    tell(`${net.name}: seals cost ${dollars(usual)} to ${dollars(most)} a day at most, however many people use them`);
    tell(`All of it is paid from ${ledger.account}`);
    if (till) tell(`${net.name}: every text earns ${dollars(PRICE)} in ${till.currencies}, paid to ${payTo}. Nobody seals for free`);
    if (till?.missing) tell(`Most AI agents pay only in USDC. ${payTo} cannot get it yet: allow token ${till.missing} in its wallet`);
    if (net.name === "mainnet") await confirmMainnet(o.yes);

    const seal = sealInto(ledger, net, o.topic, { every: EVERY });
    const service = createService({ seal, place: { network: net.name, topic: o.topic }, till });
    // For ChatGPT and Claude. Their servers send the text itself, which only ever stands in memory. A chat cannot pay, so it
    // gets no seals from a service that sells them.
    const plugin = createHandler({ seal: till ? undefined : seal, mirrors: { ...PUBLIC_MIRRORS, [net.name]: net.mirrors } });
    const both = (request, caller) => (new URL(request.url).pathname === "/mcp" ? plugin : service)(request, caller);
    const server = createServer((req, res) => answer(both, req, res, o["behind-proxy"]));
    server.requestTimeout = 10_000;
    const host = o.host ?? "127.0.0.1";
    await new Promise((done, fail) => server.once("error", fail).listen(port, host, done));
    row("log", `${o.topic} on ${net.name}`);
    say(`SERVING on http://${host}:${server.address().port}`);
    await new Promise((done) => ["SIGINT", "SIGTERM"].forEach((signal) => process.once(signal, done)));
    await new Promise((done) => server.close(done)); // whoever waits for a seal still gets it
    return { stopped: true };
  } finally {
    ledger.close();
  }
}

async function answer(service, req, res, behindProxy) {
  try {
    const { method, headers } = req;
    const base = `${behindProxy ? "https" : "http"}://${headers.host}`; // only to tell the caller what a payment is for
    const body = ["GET", "HEAD"].includes(method) ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url, base), { method, headers, body, duplex: "half" });
    const response = (await service(request, callerOf(req, behindProxy))) ?? new Response("not found", { status: 404 });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}
