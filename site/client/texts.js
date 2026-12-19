// A seal for a text: what the browser keeps, and the one hash that goes to Hedera. The format is that of ../../src/text.js.
// The browser's own SHA-256 makes the hash, and test/seal.test.mjs holds the two together.
const LEAF = "\0HashProve/text-v1\0";
const LONGEST = 100_000; // bytes

const utf8 = (text) => new TextEncoder().encode(text);
export const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (...parts) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer()));

/** The random number that hides a text: without it, anybody could test guesses against the fingerprint. */
export const newSalt = () => crypto.getRandomValues(new Uint8Array(32));

export const unhex = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));

/** The fingerprint of a text, as hex. It is all that Hedera gets. */
export const leafOf = async (salt, text) => hexOf(await sha256(utf8(LEAF), salt, await sha256(utf8(text))));

/** Why this text cannot be sealed, or nothing. */
export function problemWith(text) {
  if (!text.trim()) return "Type or paste a text first.";
  if (/\p{Surrogate}/u.test(text)) return "This text holds half a character, so it cannot be sealed.";
  if (utf8(text).length > LONGEST) return "This text is too long. It can have 100,000 bytes at most.";
}

/** The receipt, as the command line writes it. `place` is where the seal stands on Hedera, and `hashscan` shows that to people. */
export function receiptOf(text, salt, { network, topic, sequence, timestamp, index, path }) {
  const hashscan = `https://hashscan.io/${network}/transaction/${timestamp}`;
  return JSON.stringify({ hashprove: "text-receipt-v1", network, topic, sequence, hashscan, text, salt: hexOf(salt), index, path }, null, 2) + "\n";
}
