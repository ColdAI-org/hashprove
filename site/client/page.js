import { $, el } from "./strip.js";
import "./example.js";
import "./own.js";
import "./fund.js";
import "./seal.js";
import "./miners.js";

const said = document.body.appendChild(el("p", { className: "hide", role: "status" }));
for (const button of document.querySelectorAll("[data-copy]")) {
  const label = button.textContent;
  let back;
  button.hidden = false;
  button.addEventListener("click", async () => {
    const text = $(`#${button.dataset.copy}`);
    let done = button.dataset.done ?? "Copied";
    try {
      await navigator.clipboard.writeText(text.textContent);
    } catch {
      getSelection().selectAllChildren(text); // the browser refuses to copy, so leave only the last key press to do
      text.scrollIntoView({ block: "center" });
      done = "Selected. Now copy it";
    }
    button.textContent = said.textContent = done;
    clearTimeout(back);
    back = setTimeout(() => {
      button.textContent = label;
      said.textContent = "";
    }, 4000);
  });
}
