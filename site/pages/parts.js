// The pieces that several pages share.
import { HEIGHT, WIDTH, bar } from "../bars.js";
import { html, raw } from "../html.js";
import { regionsOf } from "../regions.js";

/** A # whose last stroke is a check mark. Next to a verdict, that stroke is faint until something passes, and a cross if it fails. */
export const sign = (name) => raw(`<svg class="${name}" viewBox="0 0 32 32" aria-hidden="true"><path d="M9.5 4 6.2 21.5M2.5 10.5h27M2 17.5h14.5"/><path class="tick" pathLength="1" d="M13 23.5l4.6 4.5L22.8 4"/>${name === "sign" ? '<path class="cross" d="M16.5 19.5l8 8M24.5 19.5l-8 8"/>' : ""}</svg>`);

/** What turns a clean shape into a charcoal one: the hand shakes and presses a little, and the pits of the paper stay empty. */
export const CHARCOAL = raw(`<svg class="hide" aria-hidden="true"><filter id="charcoal" x="-1%" y="-10%" width="102%" height="120%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="4" result="hand"/>
<feDisplacementMap in="SourceGraphic" in2="hand" scale="3" xChannelSelector="R" yChannelSelector="G" result="shape"/>
<feTurbulence type="fractalNoise" baseFrequency=".75 .33" numOctaves="3" seed="9"/>
<feComposite in2="hand" operator="arithmetic" k2=".62" k3=".28"/>
<feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 8 -2.05" result="tooth"/>
<feComposite in="shape" in2="tooth" operator="in"/>
</filter></svg>`);

/** One sentence on how far HashProve is. */
export const standing = (c) => {
  if (c.contract) return "Live on Hedera’s main network.";
  // Neither needs our contracts, so the website can be online before them
  return c.walletconnect ? "You can check and seal now. The rest comes at launch." : "Built and tested. Not yet live on Hedera.";
};

/** Said on every page, because the two names are so close. */
export const NOT_ANT = "$ANTS is not affiliated with Anthropic, and it has nothing to do with Anthropic’s stock, $ANT.";

/** The same for descriptions: search engines cut them off after about 160 characters. */
export const NOT_ANT_SHORT = "Not affiliated with Anthropic, and nothing to do with its stock, $ANT.";

/** The mark on everything that does not work before launch. */
export const soon = (ready) => !ready && html`<span class="soon">From launch</span>`;

/** Where HashScan, an explorer for Hedera, shows something on the main network. `kind`: contract, token or transaction. */
export const onHashScan = (kind, id, text = html`<code>${id}</code>`) => html`<a href="https://hashscan.io/mainnet/${kind}/${id}">${text}</a>`;

export const lamp = (on) => html`<span class="lamp${on ? " on" : ""}"></span>`;

export function layout(c, { path, title, description, assets, body, ld = null, robots = null }) {
  const url = c.url + path;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
${robots ? html`<meta name="robots" content="${robots}">` : html`<link rel="canonical" href="${url}">`}
${path === "/" && c.google && html`<meta name="google-site-verification" content="${c.google}">`}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ebebe8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#222221" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="${assets.style}">
${assets.fonts.map((font) => html`<link rel="preload" href="${font}" as="font" type="font/woff2" crossorigin>
`)}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" type="image/png" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="text/plain" href="/llms.txt" title="For AI agents">
<meta property="og:type" content="website">
<meta property="og:site_name" content="HashProve">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${c.url}/social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="HashProve: check that an AI reply came from the model it claims">
<meta name="twitter:card" content="summary_large_image">
${ld && html`<script type="application/ld+json">${raw(JSON.stringify(ld).replace(/</g, "\\u003c"))}</script>`}
<script type="module" src="${assets.page}"></script>
</head>
<body>
${CHARCOAL}
<a class="skip" href="#main">Skip to the content</a>
<header class="top wide">
  <a class="brand" href="/">${sign("mark")}HashProve</a>
  <p>${lamp(c.contract)}${standing(c)}</p>
  <nav aria-label="Main">
    <a href="/seal">Seal</a>
    <a href="/miners">Miners</a>
    <a href="/#check">Check</a>
    <a href="/#start">Start</a>
    <a href="/#review">Security</a>
    <a href="/#known-limits">Limits</a>
  </nav>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="wide">
    <p class="brand">${sign("mark")}HashProve</p>
    <p>${c.audit ? "HashProve is new." : "HashProve is new, and nobody outside the project has audited it."} <a href="/#known-limits">Known limits</a></p>
    <nav aria-label="More">
      <a href="/llms.txt">For AI agents: llms.txt</a>
      <a href="/llms-full.txt">All commands and formats</a>
      ${c.github && html`<a href="${c.github}">Source code</a>`}
      <a href="/#limits">What a proof does not show</a>
      <a href="/#review">Security</a>
      <a href="/miners">Miners: the mine, live</a>
      <a href="/ants">$ANTS, the reward token</a>
      <a href="/privacy">Privacy</a>
      <a href="/licences.txt">Open-source licences</a>
    </nav>
    <p class="small">HashProve is made by <a href="https://coldai.org/hashprove/">ColdAI</a>. It is an independent project, not affiliated with
      Anthropic, Hedera, Succinct or trustless-ai. ${NOT_ANT}</p>
    <p class="small">This site sets no cookies and has no analytics.</p>
  </div>
</footer>
</body>
</html>
`;
}

/** Gives a picture the grain of charcoal. The filter is on a box around it, because WebKit scales a filter on the <svg> itself. */
export const drawn = (picture) => html`<div class="drawn">${picture}</div>`;

/** The room for a verdict. Screen readers hear it when it changes. */
export const verdict = (word, why) => html`<div class="verdict" role="status">
  ${drawn(sign("sign"))}
  <p class="word">${word}</p>
  <p class="why">${why}</p>
</div>`;

/** One half of a hash's picture, see bars.js. */
export const bars = (hex, hangs) => drawn(html`<svg class="bars ${hangs ? "hangs" : "stands"}" viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true">${Array.from({ length: 32 }, (_, i) => {
  const { x, y, width, height } = bar(hex, i, hangs);
  return html`<rect x="${x}" y="${y}" width="${width}" height="${height}"/>`;
})}</svg>`);

/** Every byte of a proof, in parts, so that each part can say what it is for. */
export function bytes(file) {
  let at = 0;
  return regionsOf(file.length).map(([size, part, about]) => {
    const cells = [...file.subarray(at, at + size)];
    at += size;
    return html`<span class="of-${part}" data-about="${about}">${cells.map((b) => html`<i>${b.toString(16).padStart(2, "0")}</i>`)}</span>`;
  });
}

/** What is expected, what is claimed, and the line between them. Scripts fill in the rest. */
export const halves = (expected, claimed, below) => html`<div class="expected">
        <dl class="pins"><div><dt>${expected[0]}</dt><dd data-pin="model">${expected[1]}</dd></div></dl>
        ${bars(null, false)}
      </div>
      <div class="line"></div>
      <div class="below">
        <div class="claimed">
          ${bars(null, true)}
          <dl class="pins"><div><dt>${claimed[0]}</dt><dd data-pin="claim">${claimed[1]}</dd></div></dl>
        </div>
        ${below}
      </div>`;

/** Something that most visitors can skip. */
export const more = (title, inside) => html`<details class="more"><summary>${title}</summary><div>${inside}</div></details>`;

/** Code that still reads well when a phone breaks its lines: what is left goes in a little, and an option keeps its value. */
export const codeLines = (text) =>
  text.split(/(?<=\n)/).map((line) => {
    const parts = line.split(/(--\w[\w-]*(?: (?:"[^"]*"|[^\s\\-]\S*))?(?: \\)?)/);
    return html`<span>${parts.map((part, i) => (i % 2 ? html`<span>${part}</span>` : part))}</span>`;
  });

/** Text to copy. `id` ties the button to it. */
export const copyable = (id, label, text, { ready = true, prose = false } = {}) => html`<figure class="code${prose ? " prose" : ""}">
  <figcaption><span>${label} ${soon(ready)}</span><button type="button" data-copy="${id}" aria-label="Copy: ${label}" hidden>Copy</button></figcaption>
  <pre><code id="${id}">${prose ? text : codeLines(text)}</code></pre>
</figure>`;

/** Where a page says what HashPack wants next. `steps`: [name, what happens, what to say about it]. client/desk.js does the rest. */
export const doing = (steps) => html`<div class="doing" hidden>
        <ol>
          ${steps.map(([name, what, note]) => html`<li data-step="${name}"><b>${what}</b> <span>${note}</span></li>
          `)}
        </ol>
        <p id="ask-say" role="status"></p>
        <div id="ask-code" hidden><svg viewBox="0 0 1 1" role="img" aria-label="A code for HashPack on your phone"><path/></svg></div>
        <code id="ask-pairing" hidden></code>
        <p class="row">
          <a class="button go" id="ask-app" target="_blank" rel="noopener noreferrer" hidden>Open HashPack</a>
          <a class="button go" id="ask-fund" target="_blank" hidden>Pay HBAR in</a>
          <button type="button" id="ask-window" hidden>Show the window again</button>
          <button type="button" id="ask-phone" hidden>Use my phone instead</button>
          <span id="ask-copy" hidden><button type="button" data-copy="ask-pairing" hidden>Copy the code</button></span>
          <button type="button" id="ask-leave">Use another account</button>
          <button type="button" id="ask-stop">Cancel</button>
        </p>
      </div>`;
