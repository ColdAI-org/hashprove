import { html } from "../html.js";
import { layout } from "./parts.js";

const MIRROR = "https://mainnet.mirrornode.hedera.com";
const PRICES = "https://www.moonpay.com/legal/pricing_disclosure";

/** The number of the account, which the script fills in, with a button to copy it. */
const number = (id) => html`<span class="copied"><code id="${id}" data-account></code> <button type="button" data-copy="${id}">Copy</button></span>`;

/**
 * Paying HBAR into one's own account by card. The account comes after the #, so this page is the same for everybody.
 * MoonPay sells the HBAR, and wants its three fees named exactly so: "Network Fee", "Ecosystem Fee" and "MoonPay Fee".
 */
export const fund = (c, { assets }) =>
  layout(c, {
    path: "/fund",
    title: "Pay HBAR into your own account: HashProve",
    description: "Buy HBAR by card for your own Hedera account.",
    robots: "noindex",
    assets,
    body: html`<div class="wide fund" id="fund" data-mirror="${MIRROR}">
  <div class="say">
    <h1>Pay HBAR into your own account</h1>
    <p class="lead">HBAR is the currency of the Hedera network. You need a little of it to seal texts and to put proofs on record. You
      need none to check anything.</p>
    <noscript><p class="error">This page needs JavaScript, because the number of your account is in its address after the #.</p></noscript>
  </div>
  <div id="ask" hidden>
    <form novalidate>
      <div class="field">
        <label for="account">The number of your account on Hedera</label>
        <input type="text" id="account" placeholder="0.0.12345" inputmode="decimal" aria-describedby="ask-error account-hint" autocomplete="off" spellcheck="false">
        <p class="small" id="account-hint">The command <code>hashprove account</code> shows it, once the account is open.</p>
      </div>
      <p class="error" id="ask-error" role="alert"></p>
      <button type="submit" class="main">Go on</button>
    </form>
    <section aria-labelledby="first">
      <h2 id="first">No number yet?</h2>
      <p>Then <code>hashprove account</code> shows an address that starts with 0x. The first payment to this address opens your account,
        and gives it a number. MoonPay and many exchanges pay only to a number, but a wallet can pay to such an address:</p>
      <ol class="list">
        <li>Get a wallet for Hedera, such as <a href="https://www.hashpack.app">HashPack</a>, and make an account in it.</li>
        <li>Buy HBAR there by card, or send some to it from an exchange.</li>
        <li>From the wallet, send a little HBAR to your address that starts with 0x. The first time, that costs about 5 cents more.</li>
      </ol>
      <p>After that, <code>hashprove account</code> shows the number, and you can also pay by card directly.</p>
    </section>
  </div>
  <div id="pay" hidden>
    <p class="label">The HBAR goes to this account</p>
    <p class="account"><strong data-account></strong></p>
    <p class="warning"><strong>Pay only if this is your own account.</strong> Nobody can take a payment back. If somebody sent you this link,
      stop here: your money would be theirs.</p>

    <section aria-labelledby="by-card">
      <h2 id="by-card">By card, through MoonPay</h2>
      <p>MoonPay is a company that sells HBAR. You can buy from about $20. One dollar is enough for about 5,000 seals, or for about 32
        proofs that you mine for <a href="/ants">$ANTS</a>. Before you pay, MoonPay shows you the exact price, and how much HBAR you get for
        it.</p>
      <table class="fees">
        <thead><tr><th scope="col">On top of the HBAR</th><th scope="col">How much</th></tr></thead>
        <tbody>
          <tr><th scope="row">Network Fee</th><td>For the transfer on Hedera. MoonPay shows the amount</td></tr>
          <tr><th scope="row">Ecosystem Fee</th><td>$0.00. HashProve earns nothing here</td></tr>
          <tr><th scope="row">MoonPay Fee</th><td>4.5% by card, and at least $3.99. Through a partner’s link, such as the one here, the least can be $4.50</td></tr>
        </tbody>
      </table>
      <p class="small">From <a href="${PRICES}">MoonPay’s price list</a>, read on 2026-12-19. So $20 costs about $24 to $25, and a larger amount is
        cheaper for each dollar.</p>
      <div id="linked" hidden>
        <p class="tick"><input type="checkbox" id="mine"><label for="mine">I compared the number above with the one in my own records. It is my
          account.</label></p>
        <p><button type="button" class="main" id="go">Go on to MoonPay</button></p>
      </div>
      <p id="said" role="status"></p>
      <div id="elsewhere" hidden>
        <p>Open <a href="https://www.moonpay.com/buy/hbar">MoonPay’s page for HBAR</a>, choose the amount, and enter this as the
          address: ${number("to-moonpay")}</p>
      </div>
      <p class="small">MoonPay asks who you are, and what you enter there goes to MoonPay alone. <a href="/privacy">More on privacy</a>.
        Powered by MoonPay.</p>
    </section>

    <section aria-labelledby="by-transfer">
      <h2 id="by-transfer">From a wallet or an exchange</h2>
      <p>If you have HBAR already, send it to ${number("to-wallet")}</p>
      <p>Try 1 HBAR first, and wait until it arrives. Then send the rest.</p>
    </section>

    <section aria-labelledby="then">
      <h2 id="then">Then go back to your computer</h2>
      <p>If <code>hashprove account</code> is still running there, it sees the HBAR arrive and tells you what it is good for.
        Otherwise, run it again.</p>
    </section>
  </div>
</div>`,
  });
