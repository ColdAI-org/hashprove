import { html } from "../html.js";
import { layout } from "./parts.js";

/** What nobody but the owner can fill in. build.mjs warns about it too. */
const gap = (what) => html`<mark class="gap">To be filled in before launch: ${what}</mark>`;

export const privacy = (c, { assets }) =>
  layout(c, {
    path: "/privacy",
    title: "Privacy: HashProve",
    description: "What HashProve sees, what it keeps, and what everybody can read for ever.",
    assets,
    body: html`<div class="wide page">
  <div class="say">
    <h1>Privacy</h1>
    <p class="lead">We see as little as we can, and we write nothing down about you. What goes to the Hedera network stays there for ever, so
      no text goes there. A text only leaves a hash, which is a fingerprint: nobody can read the text from it.</p>
  </div>
  <div>
    <section aria-labelledby="site">
      <h2 id="site">This website</h2>
      <ul class="plain-list">
        <li>No cookies and no analytics. Nothing is loaded from somebody else, unless you <a href="#sealing">seal</a> or <a href="#voting">vote</a> with HashPack.</li>
        <li>Checks run in your browser. Your files and your texts stay on your device.</li>
        <li>Cloudflare delivers these pages. Like every web host, it sees your IP address and which page you open.</li>
        <li>To check a receipt, a reference, a model’s record or an account, your browser asks a <b>mirror node</b>. That is a public server
          with a copy of the ledger. It sees your IP address and what you look up, and never your text or your receipt. The page
          <a href="/miners">Miners</a> asks it for the mine’s numbers as long as you look at it.</li>
      </ul>
    </section>
    <section aria-labelledby="sealing">
      <h2 id="sealing">When you seal a text</h2>
      <p>No server of ours takes part. Your text, its receipt and your key stay with you. One hash goes to Hedera, from your own account.</p>
      <dl class="facts">
        <div><dt>What everybody can see</dt><dd>The number of your account, and when and how often it sealed something. Nobody can see what it
          sealed.</dd></div>
        <div><dt>On this website: WalletConnect</dt><dd>This page and HashPack talk through a server of another company, WalletConnect. What they
          say is encrypted, so it cannot read it. It sees your IP address, when you ask HashPack for something, and the ID of each
          transaction, which contains the number of your account. A small page of theirs also runs inside ours, and tells HashPack that you
          are really on this website. See <a href="https://walletconnect.com/privacy">their privacy policy</a>.</dd></div>
        <div><dt>On this website: HashPack</dt><dd>It is another company’s app, and sends the hash to Hedera for you. It never gets your text. See
          <a href="https://www.hashpack.app/privacy">its privacy policy</a>.</dd></div>
        <div><dt>On your receipt: HashScan</dt><dd>The link in a receipt opens another company’s website, which shows your entry on Hedera.
          Whoever opens the link shows that website their IP address. Nothing happens until somebody does. See
          <a href="https://hashscan.io">HashScan</a>.</dd></div>
        <div><dt>What your browser keeps</dt><dd>The connection to HashPack, and the number of your log. Also your text, but only until you have
          downloaded its receipt, so that nothing is lost if the page closes. All of this stays in your browser. To remove it, delete the
          data of this website in your browser’s settings.</dd></div>
        <div><dt>In a terminal or an AI app</dt><dd>The program runs on your computer. Hedera’s servers see your IP address, like every server
          that your computer talks to.</dd></div>
        <div><dt>Your AI app</dt><dd>The company behind it sees what you write there, under its own rules.</dd></div>
        <div><dt>If somebody else seals for you</dt><dd>With our program, a company can also run a sealing service for its people. It gets the
          fingerprint of your text and your IP address, and from ChatGPT or Claude on the web the text itself. We see none of that. Ask
          whoever runs it what they keep.</dd></div>
      </dl>
    </section>
    <section aria-labelledby="voting">
      <h2 id="voting">When you vote with your $ANTS</h2>
      <p>Everybody can see a vote, for ever: your account, how many $ANTS, and yes or no. WalletConnect and HashPack take part as they do when
        you <a href="#sealing">seal a text</a>. Your browser keeps what you chose until the vote is on Hedera, so that nothing is lost if the
        page closes.</p>
    </section>
    <section aria-labelledby="card">
      <h2 id="card">When you buy HBAR by card</h2>
      <p>MoonPay sells it to you on its own page, and gets what you enter there. We see none of it. If our page fills in your account
        number for you, a small program of ours at Cloudflare first puts that number and a scrambled form of your IP address into the link to
        MoonPay. It keeps neither of them. See <a href="https://www.moonpay.com/legal/privacy_policy">MoonPay’s privacy policy</a>.</p>
    </section>
    <section aria-labelledby="chats">
      <h2 id="chats">When you check in ChatGPT or Claude on the web</h2>
      <p>The HashProve app for ChatGPT, and Claude connected to hashprove.dev/mcp, send our small program at Cloudflare what you ask
        them to check: a text with its receipt, a reference to the ledger, or a proof file. It gets your IP address too, and from ChatGPT
        an anonymous number for each user. It reads the records from a mirror node, answers, and keeps nothing. Only for one minute it
        counts the requests from each address and number, so that nobody can use up the share of all. It seals nothing. The HashProve
        plugin for Claude Code and Claude’s desktop app runs on your own computer, and sends us nothing.</p>
    </section>
    <section aria-labelledby="ledger">
      <h2 id="ledger">The Hedera network</h2>
      <p>Hedera is a public ledger. Everybody can read it, and nobody can delete anything from it: not you, not we.</p>
      <ul class="plain-list">
        <li><b>A sealed text</b> leaves one hash there, with the time and the account that paid. Without your receipt, nobody can tell which
          text it stands for, or test a guess.</li>
        <li><b>A sealed proof</b> leaves the same: one hash, the time and the account.</li>
        <li><b>A proof that you make public</b> stays public. With FlashProve 0.16 it also shows how long the prompt and the reply were.</li>
        <li><b>An account and its payments</b> are public, without a name. Whoever knows that an account is yours can see all that it does.</li>
      </ul>
    </section>
    <section aria-labelledby="rights">
      <h2 id="rights">Your rights, and whom to ask</h2>
      <p>We hold nothing about you. You can ask us anyway.</p>
      <p>Who is responsible: ${c.contact ? c.contact.who : gap("a name and a postal address")}</p>
      <p>Write to: ${c.contact ? html`<a href="mailto:${c.contact.mail}">${c.contact.mail}</a>` : gap("an e-mail address")}</p>
      <p class="small">Last changed on <time>2026-12-19</time>.</p>
    </section>
  </div>
</div>`,
  });
