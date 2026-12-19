import { html } from "../html.js";
import { halves, layout, soon, verdict } from "./parts.js";

/** The official places to get HashPack, as https://www.hashpack.app/download has them. Read on 2026-12-19. */
const STORES = {
  apple: "https://apps.apple.com/app/id6444389849",
  android: "https://play.google.com/store/apps/details?id=app.hashpack.wallet.twa",
  chrome: "https://chromewebstore.google.com/detail/hashpack/gjagmgiddbbciopjhllkdnddhcglnemk",
};
const HELP = "https://hashpackapp.zendesk.com/hc/en-us/articles/17625171362321-Make-an-account";

export const sealing = (c, { assets }) =>
  layout(c, {
    path: "/seal",
    title: "Seal a text with HashPack: HashProve",
    description: "Seal any text in your browser, to show later that it existed now. With HashPack, a free wallet for phones and for Chrome.",
    assets,
    body: [form(c), guide(), questions()],
  });

// ------------------------------------------------------------------------------------------------ the form

const form = (c) => html`<section class="bench" id="sealing" aria-labelledby="seal-title" data-state="idle" data-project="${c.walletconnect ?? ""}">
  <div class="wide">
    <div class="say">
      <h1 id="seal-title">Seal a text with HashPack ${soon(c.walletconnect)}</h1>
      <p class="lead">Paste an answer from an AI, or any other text. Later, anybody who has your receipt can check that exactly this text
        existed now.</p>
      <p class="warning" id="tries" hidden><strong>This is a trial run on Hedera’s test network.</strong> It costs nothing, and the seals do not last.
        In HashPack, use an account on the test network.</p>
      <form novalidate>
        <div class="field">
          <label for="text">Your text</label>
          <textarea id="text" rows="7" aria-describedby="text-hint seal-error" autocomplete="off" spellcheck="false"></textarea>
          <p class="small" id="text-hint">It stays in this browser. Only its fingerprint goes to Hedera, a public ledger, and nobody can read
            the text from that.</p>
        </div>
        <p class="error" id="seal-error" role="alert"></p>
        <button type="submit" class="main">Seal it with HashPack</button>
        <p class="small">HashPack is a free wallet app. No HashPack yet? <a href="#hashpack">Get it in a few minutes</a>.</p>
        <noscript><p class="error">Sealing needs JavaScript. The guide below works without it.</p></noscript>
      </form>
      <div class="doing" hidden>
        <ol>
          <li data-step="connect"><b>Connect HashPack</b> <span></span></li>
          <li data-step="log"><b>Make your own log on Hedera</b> <span>About 2 cents, and only the first time.</span></li>
          <li data-step="seal"><b>Seal the text</b> <span>Less than a tenth of a cent.</span></li>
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
      </div>
    </div>
    <div class="strip">
      ${verdict("Not sealed yet", "Every letter changes the fingerprint.")}
      ${halves(
        ["The fingerprint of your text", "Nothing typed yet"],
        ["The hash on Hedera", "Nothing there yet"],
        html`<div class="keep" hidden>
          <p><a class="button go">Download the receipt</a> <button type="button">Seal another text</button></p>
          <p><strong>Keep the receipt.</strong> Nobody can check the seal without it, and nobody can make it again. It holds your whole
            text, so it is as private as the text. To check it, use <a href="/#check">the form on the first page</a>.</p>
        </div>
        <div class="told"><div class="found" hidden></div></div>`,
      )}
    </div>
  </div>
</section>`;

// ------------------------------------------------------------------------------------------------ the guide to HashPack

const account = html`<p>HashPack asks for a password for this device. Then choose the email login, enter your email address, and confirm
  it with the email that arrives. HashPack makes your account on Hedera. That is free.</p>
  <p class="small">You can also choose a recovery phrase of 24 words in place of the email. Then only you hold the key, and nobody can
    help you if you lose the words. <a href="${HELP}">HashPack’s own help</a> shows both ways.</p>`;

const money = html`<p>HBAR is the money of the Hedera network. One dollar is enough for more than 1,000 texts. Press <b>Buy</b> in HashPack to
  pay by card, or send some from an exchange. Your account number looks like 0.0.1234567.</p>
  <p class="small">By card, the smallest amount is about $20. If somebody you know has HBAR, 2 HBAR from them are enough to start.</p>`;

const guide = () => html`<section class="start wide" id="hashpack" aria-labelledby="hashpack-title">
  <h2 id="hashpack-title">How to get HashPack</h2>
  <p class="lead">HashPack is a wallet: an app that holds your account on Hedera, and asks you before anything is signed or paid. It is free.
    Another company makes it, and not HashProve.</p>
  <p class="choice" role="group" aria-label="Where do you want to use HashPack?" hidden>
    <button type="button" data-show="phone">On a phone</button>
    <button type="button" data-show="chrome">In Chrome on a computer</button>
  </p>

  <div data-device="phone">
    <h3 class="device">On a phone</h3>
    <p id="no-extension" class="small" hidden>HashPack does not work in this browser, so use your phone. This page then shows a code for it to
      scan. Or open this page in Chrome, Edge, Brave or Opera.</p>
    <ol class="guide">
      <li><h4>Install HashPack</h4>
        <p><a class="button go" href="${STORES.apple}" data-store="apple">For iPhone: App Store</a>
          <a class="button go" href="${STORES.android}" data-store="android">For Android: Google Play</a></p>
        <p class="small">Use these links. There are fake copies of HashPack.</p></li>
      <li><h4>Open it and make your account</h4>${account}</li>
      <li><h4>Pay in a little HBAR</h4>${money}</li>
      <li><h4>Come back here and seal</h4>
        <p>Paste your text above, and press <a href="#sealing">Seal it with HashPack</a>. On this phone, the page opens HashPack for you. On a computer, it
          shows a code that you scan with HashPack.</p></li>
    </ol>
  </div>

  <div data-device="chrome">
    <h3 class="device">In Chrome on a computer</h3>
    <ol class="guide">
      <li><h4>Add HashPack to Chrome</h4>
        <p><a class="button go" href="${STORES.chrome}">HashPack in the Chrome Web Store</a></p>
        <p>Press <b>Add to Chrome</b>, then <b>Add extension</b>. It works the same way in Edge, Brave and Opera.</p>
        <p class="small">Use this link. There are fake copies of HashPack.</p></li>
      <li><h4>Keep it in view</h4>
        <p>Press the puzzle piece at the top right of Chrome, and then the pin next to HashPack. Now its icon stays there.</p></li>
      <li><h4>Open it and make your account</h4>
        <p>Press the HashPack icon.</p>${account}</li>
      <li><h4>Pay in a little HBAR</h4>${money}</li>
      <li><h4>Load this page again, and seal</h4>
        <p><button type="button" id="reload">Load this page again</button></p>
        <p>The page finds HashPack only after that. Then paste your text above, and press <a href="#sealing">Seal it with HashPack</a>. HashPack opens a
          window and asks you.</p></li>
    </ol>
  </div>

  <p class="warning"><strong>Never give anybody your 24 words, your private key or your password.</strong> Type them only into HashPack itself, and
    never into a website, not even into this one. Nobody from HashPack or HashProve will ever ask you for them.</p>
</section>`;

// ------------------------------------------------------------------------------------------------ what people ask

const questions = () => html`<section class="start wide" aria-labelledby="questions">
  <h2 id="questions">Good to know</h2>
  <dl class="facts">
    <div><dt>What does it cost?</dt><dd>The first time about 2 cents, for a log of your own on Hedera. After that, less than a tenth of a cent for each
      text. HashPack takes it from your account and pays the network. HashProve gets nothing.</dd></div>
    <div><dt>What does a seal show?</dt><dd>That exactly this text existed at that time. It does not show who wrote it, or which model. That takes
      <a href="/#kinds">a proof</a>, and only whoever runs the model can make one.</dd></div>
    <div><dt>Who can see what?</dt><dd>Everybody can see that your account sealed something, and when. Nobody can see what. <a href="/privacy">More on
      privacy</a>.</dd></div>
    <div><dt>What can go wrong?</dt><dd>HashPack shows you every transaction before you approve it. The network can take at most 10 cents for your
      log, and 1 cent for a seal. HashProve is new, so read the <a href="/#known-limits">known limits</a>.</dd></div>
    <div><dt>Can I use a Ledger?</dt><dd>No. HashPack says that accounts on a Ledger cannot sign for websites. Use another account in HashPack.</dd></div>
    <div><dt>Can my AI app do it?</dt><dd>Yes. Claude Code, Cursor and Claude Desktop can seal their own answers. <a href="/#seal">Two commands</a> set
      that up, with a small account of its own.</dd></div>
  </dl>
</section>`;
