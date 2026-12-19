import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/** Something to tell the user. `rejected`: the evidence is bad. Otherwise nothing could be decided. */
export class Problem extends Error {
  constructor(message, rejected = false) {
    super(message);
    this.name = "Problem";
    this.rejected = rejected;
  }
}
export const stop = (message) => {
  throw new Problem(message);
};
export const reject = (message) => {
  throw new Problem(message, true);
};

/** Text from outside, safe to print: whatever a terminal would obey, hide or turn around is written as \u{…}. */
export const visible = (text) =>
  String(text).replace(/[\p{C}\u2028\u2029]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);

export function sha256(...parts) {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
}

/** 32 bytes as 64 lower-case hex digits. Takes them with or without 0x. */
export function hash32(text, what) {
  const m = typeof text === "string" && /^(?:0x)?([0-9a-f]{64})$/i.exec(text);
  return m ? m[1].toLowerCase() : stop(`${what} must be 64 hex digits`);
}

/** The bytes of a base64 text in its one usual spelling, or null. */
export function base64(text) {
  const bytes = Buffer.from(typeof text === "string" ? text : "", "base64");
  return bytes.toString("base64") === text ? bytes : null;
}

export function readFile(path, what) {
  try {
    return readFileSync(path);
  } catch (e) {
    return stop(`cannot read the ${what} at ${path} (${e.code ?? e.message})`);
  }
}

export const isEntityId = (text) => typeof text === "string" && /^0\.0\.[1-9]\d{0,17}$/.test(text);

/** "0.0.TOPIC/N": record N of a topic, or serial N of a token. */
export function parseRef(text, what) {
  const m = /^(0\.0\.[1-9]\d{0,17})\/([1-9]\d{0,14})$/.exec(text ?? "");
  return m ? { id: m[1], number: Number(m[2]) } : stop(`${what} must look like 0.0.12345/1`);
}

/** Consensus timestamps are "seconds.nanoseconds". */
export const when = (timestamp) =>
  new Date(Number(timestamp.split(".")[0]) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
