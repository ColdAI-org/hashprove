import { html } from "../html.js";
import { layout } from "./parts.js";

export const missing = (c, { assets }) =>
  layout(c, {
    path: "/404",
    title: "No page here: HashProve",
    description: "There is no page at this address.",
    robots: "noindex",
    assets,
    body: html`<div class="wide missing">
  <h1>No page here</h1>
  <p class="lead">This address does not exist. The check is on the <a href="/">first page</a>.</p>
</div>`,
  });
