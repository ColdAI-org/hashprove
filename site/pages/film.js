import { html } from "../html.js";
import { layout, onHashScan } from "./parts.js";

/** The film about HashProve. No page links to it and search engines leave it out: people get the link from us. */
export const film = (c, { assets }) =>
  layout(c, {
    path: "/film",
    title: "The film: HashProve",
    description: "How anybody can check which AI model gave an answer, in two minutes.",
    robots: "noindex",
    assets,
    body: html`<div class="wide film">
  <h1>HashProve in two minutes</h1>
  <p class="lead">How anybody can check which AI model gave an answer.</p>
  <video controls playsinline preload="metadata" width="1920" height="1080" poster="${assets.film.poster}" aria-label="The film about HashProve">
    <source src="${assets.film.video}" type="video/mp4">
    <track kind="captions" srclang="en" label="English" src="${assets.film.captions}">
    <a href="${assets.film.video}">Your browser cannot play the film here. Open the file.</a>
  </video>
  <p class="acts"><a class="button go" href="/#check">Check a real proof yourself</a>
    ${c.contract && c.firstProof && html`<span>${onHashScan("transaction", c.firstProof, "The first proof on Hedera")}</span>`}
    ${c.github && html`<a href="${c.github}">Source code</a>`}</p>
  <p class="small">HashProve is built on FlashProve, Anthropic’s open-source proof system. It is an independent project, and it is not
    affiliated with Anthropic or Hedera.</p>
</div>`,
  });
