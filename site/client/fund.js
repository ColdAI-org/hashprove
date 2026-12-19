// Pays HBAR into the visitor's own account, by card. The number of the account comes after the # in the address, so no server
// sees it before the visitor goes on. Anybody can make such a link, so the page makes sure that it is the visitor's own account.
import { $, sentence } from "./strip.js";

const ACCOUNT = /^0\.0\.[1-9]\d{0,17}$/;

const root = $("#fund");
if (root) {
  const { mirror } = root.dataset;
  const ask = $("#ask", root);
  const pay = $("#pay", root);
  const linked = $("#linked", root); // the way to MoonPay with a link that our server signs, and the other way
  const elsewhere = $("#elsewhere", root);
  const mine = $("#mine", root);
  const go = $("#go", root);
  const said = $("#said", root);
  let account = null;
  let card = null; // whether our server signs such links. null: not known yet

  const json = async (url, options) => {
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
    return { status: res.status, body: await res.json() };
  };

  /** Whether Hedera has this account: true, false, or null if nobody could tell. */
  async function exists(id) {
    try {
      const { status, body } = await json(`${mirror}/api/v1/accounts/${id}?transactions=false`);
      return status === 404 ? false : status === 200 ? body.account === id && !body.deleted : null;
    } catch {
      return null;
    }
  }
  const signs = async () => {
    try {
      return (await json("/api/card")).body.card === true;
    } catch {
      return false;
    }
  };

  async function open() {
    const id = location.hash.slice(1).replaceAll("%20", "");
    account = ACCOUNT.test(id) ? id : null;
    ask.hidden = !!account;
    pay.hidden = !account;
    mine.checked = false;
    said.textContent = "";
    $("#ask-error", root).textContent = id && !account ? "This link has no account number that makes sense. It looks like 0.0.12345." : "";
    if (!account) return;
    for (const e of root.querySelectorAll("[data-account]")) e.textContent = account;
    const there = await exists(account);
    if (account !== id) return; // another number since
    if (there === false) {
      pay.hidden = true;
      ask.hidden = false;
      $("#ask-error", root).textContent = `Hedera’s main network has no account ${id}. Do not pay. Look at the number once more.`;
      return;
    }
    if (there === null) said.textContent = "Nobody could tell us whether this account exists. Look at the number twice.";
    card ??= await signs();
    elsewhere.hidden = card;
    linked.hidden = !card;
  }

  go.addEventListener("click", async () => {
    if (!mine.checked) {
      said.textContent = "First make sure that it is your own account, and tick the box.";
      return mine.focus();
    }
    go.disabled = true;
    said.textContent = "One moment.";
    try {
      const options = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) };
      const { status, body } = await json("/api/card", options);
      if (status !== 200) throw new Error(sentence(String(body.error ?? status)));
      const url = new URL(body.url);
      // The link is the server's word. It has to lead to MoonPay, and to this account.
      if (url.origin !== "https://buy.moonpay.com" || url.searchParams.get("walletAddress") !== account) throw new Error("The link does not fit your account.");
      location.assign(url);
    } catch (e) {
      said.textContent = `That did not work. ${e.message} You can still go to MoonPay yourself, see below.`;
      elsewhere.hidden = false;
    }
    go.disabled = false;
  });
  mine.addEventListener("change", () => (said.textContent = ""));
  $("form", ask).addEventListener("submit", (e) => {
    e.preventDefault();
    const wanted = `#${$("input", ask).value.trim()}`;
    if (location.hash === wanted) open();
    else location.hash = wanted;
  });
  addEventListener("hashchange", open);
  open();
}
