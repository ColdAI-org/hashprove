// The panel that a chat shows for a sealed text: what was sealed, when, and the receipt to save. It follows the open
// standard MCP Apps (https://modelcontextprotocol.io/extensions/apps), which ChatGPT and Claude share: a page in a closed
// frame that talks to the chat with messages. It loads nothing. The text comes out of the receipt and not from the model,
// and it only ever goes in as text, never as HTML.
export const PANEL_TYPE = "text/html;profile=mcp-app";
export const PANEL_URI = "ui://hashprove/seal-1.html"; // chats keep the page, so a new version needs a new name
export const RECEIPT = "dev.hashprove/receipt"; // where the answer of seal_text carries the receipt, for the panel alone

export const PANEL = String.raw`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HashProve seal</title>
<style>
  :root {
    color-scheme: light dark;
    --ground: var(--color-background-primary, light-dark(#f5f5f2, #262625));
    --ink: var(--color-text-primary, light-dark(#1b1b1a, #f0f0ec));
    --soft: var(--color-text-secondary, light-dark(#4a4a47, #bcbcb8));
    --line: var(--color-border-primary, light-dark(#7b7b77, #8f8f8b));
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body {
    margin: 0;
    padding: 16px;
    background: var(--ground);
    color: var(--ink);
    font: 15px/1.5 var(--font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  }
  header { display: flex; align-items: center; gap: 12px; }
  svg { flex: none; width: 32px; height: 32px; }
  h1, p, pre { margin: 0; }
  h1 { font-size: 17px; line-height: 1.3; }
  p { margin-top: 10px; text-wrap: pretty; }
  header p { margin-top: 0; }
  .soft { color: var(--soft); }
  #text {
    margin-top: 8px;
    padding-inline-start: 12px;
    border-inline-start: 2px solid var(--line);
    font: inherit;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    unicode-bidi: plaintext;
    overflow: clip;
  }
  mark { margin: 0 1px; padding: 0 4px; border: 1px solid var(--line); border-radius: 4px; background: none; color: inherit; font-size: 12px; }
  #text.cut { -webkit-mask: linear-gradient(#000 calc(100% - 4lh), transparent); mask: linear-gradient(#000 calc(100% - 4lh), transparent); }
  #text.roll { overflow: auto; }
  button {
    min-height: 44px;
    padding: 8px 18px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  #save { border-color: var(--ink); background: var(--ink); color: var(--ground); }
  #more { display: block; padding-inline: 13px; border-color: transparent; text-decoration: underline; text-underline-offset: 3px; }
  button:disabled { opacity: 0.6; cursor: default; }
  :focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  .buttons { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  textarea { display: block; width: 100%; height: 76px; margin-top: 10px; background: none; color: inherit; font: 12px/1.5 var(--font-mono, ui-monospace, monospace); }
  .bar { height: 12px; margin-top: 12px; border-radius: 6px; background: var(--line); opacity: 0.35; }
  .bar:last-child { width: 60%; }
  @media (prefers-reduced-motion: no-preference) {
    .bar { animation: wait 1.6s ease-in-out infinite alternate; }
    @keyframes wait { to { opacity: 0.12; } }
  }
</style>

<main>
<header>
  <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9.5 4 6.2 21.5M2.5 10.5h27M2 17.5h14.5M22.8 4 17.6 28l-4.6-4.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"/></svg>
  <div aria-live="polite">
    <h1 id="title">Sealing the text</h1>
    <p id="time" class="soft">This can take 15 seconds.</p>
  </div>
</header>
<div id="wait" aria-hidden="true"><div class="bar"></div><div class="bar"></div><div class="bar"></div></div>
<div id="seal" hidden>
  <p id="size" class="soft"></p>
  <pre id="text" dir="auto"></pre>
  <button id="more" type="button" aria-controls="text" hidden></button>
  <p id="unseen" hidden></p>
  <p id="tries" hidden></p>
  <p id="shows"></p>
  <div class="buttons">
    <button id="save" type="button">Save receipt</button>
    <button id="copy" type="button">Copy receipt</button>
  </div>
  <p id="said" role="status" class="soft"></p>
  <textarea id="raw" readonly spellcheck="false" aria-label="The receipt" hidden></textarea>
</div>
</main>

<script>
(() => {
  const RECEIPT = "${RECEIPT}";
  const KEEP = "Keep the receipt: nobody can check the seal without it. It holds the text.";
  const $ = (id) => document.getElementById(id);
  let receipt, file;
  let context = {}; // how the chat looks at the moment
  let can = {}; // what the chat can do for a panel
  let open = false;

  // ---------------------------------------------------------------- talking to the chat
  const asked = new Map();
  let next = 1;
  const tell = (message) => window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const ask = (method, params) =>
    new Promise((done, fail) => {
      asked.set(next, { done, fail });
      tell({ id: next++, method, params });
    });
  const news = new Map([
    ["ui/notifications/tool-result", show],
    ["ui/notifications/tool-cancelled", () => end("Not sealed", "There is no receipt, so the text counts as not sealed.")],
    ["ui/notifications/host-context-changed", dress],
  ]);
  window.addEventListener("message", ({ source, data }) => {
    if (source !== window.parent || data?.jsonrpc !== "2.0") return;
    const { id, method, params, result, error } = data;
    if (method === undefined) {
      const one = asked.get(id);
      asked.delete(id);
      return error ? one?.fail(error) : one?.done(result ?? {});
    }
    if (id === undefined) return news.get(method)?.(params ?? {});
    const known = ["ping", "ui/resource-teardown"].includes(method);
    tell(known ? { id, result: {} } : { id, error: { code: -32601, message: "Method not found" } });
  });

  // ---------------------------------------------------------------- looking like the chat
  const COLOURS = ["background", "text", "border"].map((part) => "--color-" + part + "-primary").concat("--color-text-secondary");
  function dress(change) {
    context = { ...context, ...change };
    const { style } = document.documentElement;
    if (change.theme) style.colorScheme = change.theme;
    const theirs = change.styles?.variables ?? {};
    // All of the chat's colours or none: its ink on our ground could be hard to read.
    const all = COLOURS.every((name) => theirs[name]);
    for (const name of [...(all ? COLOURS : []), "--font-sans", "--font-mono"]) if (theirs[name]) style.setProperty(name, theirs[name]);
    const edge = change.safeAreaInsets;
    if (edge) document.body.style.padding = ["top", "right", "bottom", "left"].map((side) => 16 + (edge[side] || 0) + "px").join(" ");
    fit();
  }
  /** How tall the panel is by itself, whatever height the chat gives it at the moment. */
  function tall() {
    const { style } = document.documentElement;
    style.height = "max-content";
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    style.height = "";
    return height;
  }
  /**
   * A long text is cut, with a way to see all of it: in a larger view if the chat has one. A chat clips what is too tall,
   * which would take the buttons away, so the text gives way to them.
   */
  function fit() {
    const [text, more] = [$("text"), $("more")];
    const large = context.displayMode === "fullscreen";
    more.hidden = large;
    more.textContent = open ? "Show less" : "Show all";
    text.style.maxHeight = open || large ? "none" : "12lh";
    const over = large ? 0 : tall() - (context.containerDimensions?.maxHeight || Infinity);
    if (over > 0) text.style.maxHeight = Math.max(80, text.clientHeight - over) + "px";
    const cut = text.scrollHeight > text.clientHeight + 1;
    text.classList.toggle("cut", cut && !open);
    text.classList.toggle("roll", cut && open);
    text.tabIndex = cut && open ? 0 : -1; // so that the keys can move it
    more.hidden = large || !(cut || open);
    more.setAttribute("aria-expanded", String(open));
  }
  let told = "";
  const now = () => ({ width: Math.ceil(window.innerWidth), height: tall() });
  const measure = () =>
    requestAnimationFrame(() => {
      if (told === JSON.stringify(now())) return;
      fit();
      const params = now();
      told = JSON.stringify(params);
      tell({ method: "ui/notifications/size-changed", params });
    });

  // ---------------------------------------------------------------- the seal
  const say = (words) => ($("said").textContent = words);
  function end(title, words) {
    $("wait").hidden = true;
    $("title").textContent = title;
    $("time").textContent = words;
  }
  // What turns a text around or stays out of sight. Whoever keeps the receipt has to know that it is there.
  const HIDDEN =
    /([\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e0fff}])/u;
  function mark(character) {
    const one = document.createElement("mark");
    one.textContent = "U+" + character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
    return one;
  }
  function show(result) {
    const also = window.openai?.toolResponseMetadata; // where ChatGPT has kept it before the standard
    receipt = result._meta?.[RECEIPT] ?? also?.mcp_tool_result?._meta?.[RECEIPT] ?? also?.[RECEIPT];
    const about = result.structuredContent ?? {};
    const sealed = about.result === "sealed";
    if (!receipt && about.receipt) receipt = JSON.stringify(about.receipt, null, 2) + "\n";
    if (!receipt && sealed) return end("Sealed on Hedera", "The chat has not handed the receipt to this panel. If you have no copy yet, ask to seal the text again, with the receipt in the answer.");
    if (!receipt) return end("Not sealed", about.meaning ?? "There is no receipt, so the text counts as not sealed.");

    const { text, network } = JSON.parse(receipt);
    const tries = network === "mainnet" ? "" : network + " only: a network for tries, which is reset from time to time.";
    if (sealed) end(tries ? "Sealed on " + network + " only" : "Sealed on Hedera", about.sealed_at);
    else end("Not confirmed yet", "The ledger does not show this seal yet. Check the receipt again later.");
    $("tries").hidden = !tries;
    $("tries").textContent = tries && "This is " + tries;
    file = ["hashprove", (about.sealed_at ?? "").replace(/\D+/g, "")].filter(Boolean).join("-") + ".seal.json";
    const characters = (n) => n.toLocaleString("en-US") + (n === 1 ? " character" : " characters");
    $("size").textContent = "The sealed text, " + characters([...text].length);
    const parts = text.split(HIDDEN); // every second part is a character that nobody sees
    const unseen = (parts.length - 1) / 2;
    const marked = unseen <= 500;
    $("text").replaceChildren(...(marked ? parts.map((part, i) => (i % 2 ? mark(part) : part)) : [text]));
    $("unseen").hidden = !unseen;
    $("unseen").textContent = characters(unseen) + " of it cannot be seen. " + (marked ? "Their numbers are marked above." : "");
    $("shows").textContent = sealed
      ? "The seal shows that exactly this text existed then. It does not show who or which model wrote it."
      : "A seal never shows who or which model wrote a text.";
    say(about.receipt_file ? "The receipt is saved on this computer, too: " + about.receipt_file : KEEP);
    $("seal").hidden = false;
    fit();
  }

  $("more").addEventListener("click", async () => {
    if (!open && context.availableDisplayModes?.includes("fullscreen")) {
      const { mode } = await ask("ui/request-display-mode", { mode: "fullscreen" }).catch(() => ({}));
      if (mode === "fullscreen") return dress({ displayMode: mode });
    }
    open = !open;
    fit();
  });

  async function save() {
    if (!can.downloadFile) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([receipt], { type: "application/json" }));
      link.download = file;
      link.click();
      return say("If no file was saved, copy the receipt instead. " + KEEP);
    }
    const resource = { uri: "file:///" + file, mimeType: "application/json", text: receipt };
    const { isError } = await ask("ui/download-file", { contents: [{ type: "resource", resource }] }).catch(() => ({ isError: true }));
    say(isError ? "The receipt was not saved. Try again, or copy it. " + KEEP : "Saved. " + KEEP);
  }
  $("save").addEventListener("click", async ({ currentTarget: button }) => {
    button.disabled = true; // a chat takes one such request at a time
    await save();
    button.disabled = false;
  });

  $("copy").addEventListener("click", async () => {
    const copied = "Copied. Paste it into a new text file, and keep that: nobody can check the seal without it.";
    try {
      await navigator.clipboard.writeText(receipt);
      return say(copied);
    } catch {
      // Many chats give a panel no clipboard. The old way may still work, and the last one always does: by hand.
    }
    const raw = $("raw");
    raw.hidden = false;
    raw.value = receipt;
    raw.focus();
    raw.select();
    if (document.execCommand("copy")) {
      raw.hidden = true;
      $("copy").focus();
      return say(copied);
    }
    say("This chat does not let the panel copy. The whole receipt is marked below: copy it from there, and keep it.");
  });

  const hello = { protocolVersion: "2026-01-26", appInfo: { name: "HashProve", version: "1" } };
  ask("ui/initialize", { ...hello, appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] } }).then((host) => {
    can = host.hostCapabilities ?? {};
    dress(host.hostContext ?? {});
    tell({ method: "ui/notifications/initialized" });
    new ResizeObserver(measure).observe(document.body);
  });
})();
</script>
</html>
`;
