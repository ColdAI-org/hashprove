// Draws the pictures in static/ with an installed Chrome, from the same parts as the pages:
//   node pictures/make.mjs "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { site } from "../build.mjs";
import config from "../config.js";
import { html } from "../html.js";
import { CHARCOAL, bars, sign } from "../pages/parts.js";
import { serve } from "../serve.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const work = mkdtempSync(join(tmpdir(), "hashprove-pictures-"));
const dist = join(work, "dist");
const { commitment_id } = JSON.parse(readFileSync(here("../../fixtures/full-size/summary.json"), "utf8"));
const commitment = commitment_id.slice(2);

const PICTURES = {
  "social.png": {
    size: [1200, 630],
    body: html`<div class="social">
  <p class="brand">${sign("mark")}HashProve</p>
  <h1>Check that an AI reply came from the model it claims.</h1>
  ${bars(commitment, false)}
  <div class="line"></div>
  <div class="below">${bars(commitment, true)}<p class="word">hashprove.dev</p></div>
</div>`,
  },
  "apple-touch-icon.png": { size: [180, 180], body: html`<div class="icon">${sign("sign")}</div>` },
  "favicon.png": { size: [48, 48], body: html`<div class="icon plain">${sign("mark")}</div>` },
};

await site(config, dist);
const style = /href="(\/assets\/style[^"]+)"/.exec(readFileSync(join(dist, "index.html"), "utf8"))[1];
writeFileSync(join(dist, "pictures.css"), readFileSync(here("pictures.css")));
for (const [name, { body }] of Object.entries(PICTURES)) {
  const page = html`<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title><link rel="stylesheet" href="${style}"><link rel="stylesheet" href="/pictures.css"><body data-state="passed">${CHARCOAL}${body}</body></html>`;
  writeFileSync(join(dist, `${name}.html`), String(page));
}
const server = await serve(dist, 0);
const chrome = spawn(process.argv[2], ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(work, "profile")}`, "--no-first-run", "--disable-extensions", "--disable-background-networking", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
try {
  const address = await new Promise((done, fail) => {
    let said = "";
    chrome.on("error", fail).on("exit", () => fail(new Error(said)));
    chrome.stderr.on("data", (text) => /ws:\/\/\S+/.test((said += text)) && done(/ws:\/\/\S+/.exec(said)[0]));
  });
  const socket = new WebSocket(address);
  await new Promise((done) => (socket.onopen = done));
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
  };
  let id = 0;
  const ask = (method, params, sessionId) => new Promise((done) => (waiting.set(++id, done), socket.send(JSON.stringify({ id, method, params, sessionId }))));
  const { targetId } = await ask("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await ask("Target.attachToTarget", { targetId, flatten: true });
  for (const [name, { size: [width, height] }] of Object.entries(PICTURES)) {
    await ask("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await ask("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] }, sessionId);
    await ask("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/${name}.html` }, sessionId);
    const ready = "new Promise((done) => { const look = () => document.readyState === 'complete' ? document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(done))) : setTimeout(look, 20); look(); })";
    await ask("Runtime.evaluate", { expression: ready, awaitPromise: true }, sessionId);
    const { data } = await ask("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = Buffer.from(data, "base64");
    writeFileSync(here(`../static/${name}`), file);
    console.log(`${name}: ${width} x ${height}, ${file.length} bytes`);
  }
  await ask("Browser.close");
} finally {
  chrome.kill();
  server.close();
  server.closeAllConnections();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
