// The part of node:crypto that ../../../src uses, over the hash library that its EVM brings along.
// By path, so that it is the tool's own copy. The packages of this website bring an older one.
import { blake2b } from "../../../node_modules/@noble/hashes/blake2.js";
import { sha256, sha384 } from "../../../node_modules/@noble/hashes/sha2.js";
import { Buffer, missing } from "./buffer.js";

const KINDS = { sha256, sha384, blake2b512: blake2b };

class Hash {
  constructor(state) {
    this.state = state;
  }
  update(data) {
    this.state.update(typeof data === "string" ? Buffer.from(data) : data);
    return this;
  }
  copy() {
    return new Hash(this.state.clone());
  }
  digest(encoding) {
    const out = Buffer.from(this.state.digest());
    return encoding ? out.toString(encoding) : out;
  }
}

export const createHash = (kind) => new Hash((KINDS[kind] ?? missing(`hash ${kind}`)).create());
export const randomBytes = (size) => crypto.getRandomValues(Buffer.alloc(size));
