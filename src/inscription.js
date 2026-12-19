// Files kept whole on the Consensus Service, in the HCS-1 format that hashinals use.
import { brotliDecompressSync, constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { reject, sha256, stop } from "./util.js";

const PIECE = 1000; // characters in a message, which leaves room for the JSON around them
const MAX_MESSAGES = 200;
const MAX_FILE = 5_000_000;

/** @returns the memo that the file's topic must have, and its messages */
export function encodeFile(file, mime) {
  const packed = zstdCompressSync(file, { params: { [constants.ZSTD_c_compressionLevel]: 10 } });
  const text = `data:${mime};base64,${packed.toString("base64")}`;
  const messages = [];
  for (let i = 0; i < text.length; i += PIECE) {
    messages.push(JSON.stringify({ o: messages.length, c: text.slice(i, i + PIECE) }));
  }
  if (messages.length > MAX_MESSAGES) stop(`this file takes ${messages.length} messages, and the limit is ${MAX_MESSAGES}`);
  return { memo: `${sha256(file).toString("hex")}:zstd:base64`, messages };
}

/**
 * The file in a topic, and the message that completes it. The topic's memo holds the file's SHA-256, and nobody can
 * change a memo without an admin key. But whoever holds the submit key can write more at any time, so the file ends as
 * soon as its pieces give the one that the memo names.
 */
export function decodeFile(log) {
  const [, digest, packing] = /^([0-9a-f]{64}):(zstd|brotli):base64$/.exec(log.memo) ?? reject(`${log.topic} holds no HCS-1 file`);
  if (!log.permanent || !log.guarded) reject(`${log.topic} breaks HCS-1: it needs a submit key and no admin key`);
  const pieces = [];
  log.messages.forEach((m, index) => {
    let piece;
    try {
      piece = JSON.parse(m.bytes.toString("utf8"));
    } catch {
      return;
    }
    const fits = Number.isSafeInteger(piece?.o) && piece.o >= 0 && piece.o < log.messages.length;
    if (fits && typeof piece.c === "string") pieces[piece.o] ??= { text: piece.c, index };
  });
  const unpack = packing === "zstd" ? zstdDecompressSync : brotliDecompressSync;
  let text = "";
  let last = 0;
  let trouble = "is damaged";
  for (let i = 0; pieces[i]; i++) {
    text += pieces[i].text;
    last = Math.max(last, pieces[i].index);
    const [, mime, body] = /^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/=]*)$/.exec(text) ?? [];
    if (!mime || (body.length % 4 && pieces[i + 1])) continue; // base64 comes in groups of four
    try {
      const file = unpack(Buffer.from(body, "base64"), { maxOutputLength: MAX_FILE });
      if (sha256(file).toString("hex") === digest) return { mime, file, at: log.messages[last] };
      trouble = "is not the one its memo names";
    } catch {
      trouble = "does not unpack";
    }
  }
  return reject(`the file in ${log.topic} ${trouble}`);
}

export const locator = (topic) => `hcs://1/${topic}`;
export const topicOf = (uri) => /^hcs:\/\/1\/(0\.0\.[1-9]\d{0,17})$/.exec(uri ?? "")?.[1];
