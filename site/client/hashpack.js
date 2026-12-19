// HashPack on the visitor's device: how to find it, how to open it, and which steps of the guide fit.
import { $ } from "./strip.js";

const agent = navigator.userAgent;
const android = /Android/i.test(agent);
/** An iPad says that it is a Mac, but no Mac has a touch screen. */
export const phone = android || /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);

// The extension listens on the page. These are the messages of Hedera's own library for websites.
let extension;
const say = (message) => postMessage(message, location.origin);
addEventListener("message", ({ source, data }) => {
  if (source === window && data?.type === "hedera-extension-response" && /hashpack/i.test(data.metadata?.name)) extension = data.metadata.id;
});

/** Whether HashPack is an extension of this browser. It answers at once, or it is not there. */
export async function installed() {
  for (let tries = 0; !extension && !phone && tries < 4; tries++) {
    say({ type: "hedera-extension-query" });
    await new Promise((done) => setTimeout(done, 100));
  }
  return !!extension;
}
/** Hands the extension the code of a connection. It opens a window, where the visitor picks an account. */
export const pair = (pairingString) => say({ type: `hedera-extension-connect-${extension}`, pairingString });
export const showWindow = () => say({ type: `hedera-extension-open-${extension}` });

/** A link that opens the app on a phone, to connect or to look at a request. */
export const appLink = (what) => `https://link.hashpack.app/wc?${new URLSearchParams(what)}`;

// The guide: the steps for this device, and the others a tap away. Without this script, both stand one below the other.
const guide = $("#hashpack");
if (guide) {
  const choices = [...guide.querySelectorAll("[data-show]")];
  const show = (device) => {
    for (const steps of guide.querySelectorAll("[data-device]")) steps.hidden = steps.dataset.device !== device;
    for (const choice of choices) choice.setAttribute("aria-pressed", choice.dataset.show === device);
  };
  for (const choice of choices) choice.addEventListener("click", () => show(choice.dataset.show));
  $(".choice", guide).hidden = false;
  if (phone) for (const store of guide.querySelectorAll("[data-store]")) store.hidden = store.dataset.store !== (android ? "android" : "apple");
  $("#reload", guide).addEventListener("click", () => location.reload());
  show(phone || !/Chrome\//.test(agent) ? "phone" : "chrome"); // Safari and Firefox have no HashPack, but a phone has
  $("#no-extension", guide).hidden = phone || /Chrome\//.test(agent);
}
