// The part of Node's Buffer that ../../../src uses. test/stand-ins.test.mjs compares it with the real one.
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const SIX_BITS = new Int8Array(256).fill(-1);
for (let i = 0; i < 64; i++) SIX_BITS[BASE64.charCodeAt(i)] = i;
SIX_BITS[0x2d] = 62; // "-" and "_", the other alphabet
SIX_BITS[0x5f] = 63;

const DECODE = {
  utf8: (text) => new TextEncoder().encode(text),
  latin1: (text) => Uint8Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)),
  /** As Node does it: look at the low byte of each character, and end at the first pair that is not hex. */
  hex(text) {
    const out = [];
    for (let i = 0; i + 1 < text.length; i += 2) {
      const pair = String.fromCharCode(text.charCodeAt(i) & 0xff, text.charCodeAt(i + 1) & 0xff);
      if (!/^[0-9a-f]{2}$/i.test(pair)) break;
      out.push(parseInt(pair, 16));
    }
    return out;
  },
  /** The same here: the low byte of each character. Skip what is not base64, and end at the first "=". */
  base64(text) {
    const out = new Uint8Array(Math.ceil((text.length * 3) / 4));
    let length = 0;
    let bits = 0;
    let held = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i) & 0xff;
      if (c === 0x3d) break;
      if (SIX_BITS[c] < 0) continue;
      bits = ((bits << 6) | SIX_BITS[c]) & 0xffff;
      held += 6;
      if (held >= 8) out[length++] = bits >> (held -= 8);
    }
    return out.subarray(0, length);
  },
};

const ENCODE = {
  utf8: (bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
  latin1: (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join(""),
  hex: (bytes) => Array.from(bytes, (b) => HEX[b]).join(""),
  base64(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const three = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
      out += BASE64[three >> 18] + BASE64[(three >> 12) & 63];
      out += i + 1 < bytes.length ? BASE64[(three >> 6) & 63] : "=";
      out += i + 2 < bytes.length ? BASE64[three & 63] : "=";
    }
    return out;
  },
};

/** Says so instead of guessing, if src one day uses more of Node than is here. */
export const missing = (what) => {
  throw new Error(`the browser build of HashProve has no ${what}`);
};
const codec = (table, name) => (Object.hasOwn(table, name) ? table[name] : missing(`encoding ${name}`));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export class Buffer extends Uint8Array {
  static alloc(size) {
    return new Buffer(size);
  }
  static byteLength(text) {
    return DECODE.utf8(text).length;
  }
  static from(value, encoding = "utf8") {
    const bytes = typeof value === "string" ? codec(DECODE, encoding)(value) : value;
    const out = new Buffer(bytes.length);
    out.set(bytes);
    return out;
  }
  static concat(parts) {
    const out = new Buffer(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  toString(encoding = "utf8", start = 0, end = this.length) {
    return codec(ENCODE, encoding)(this.subarray(start, end));
  }
  equals(other) {
    return this.length === other.length && this.every((b, i) => b === other[i]);
  }
  readUInt16BE(at) {
    return view(this).getUint16(at);
  }
  readUInt32BE(at) {
    return view(this).getUint32(at);
  }
  readUInt32LE(at) {
    return view(this).getUint32(at, true);
  }
  writeUInt32BE(n, at) {
    view(this).setUint32(at, n);
  }
  writeUInt32LE(n, at = 0) {
    view(this).setUint32(at, n, true);
  }
  writeInt32BE(n, at) {
    view(this).setInt32(at, n);
  }
  writeBigInt64BE(n, at) {
    view(this).setBigInt64(at, n);
  }
  writeBigUInt64LE(n, at = 0) {
    view(this).setBigUint64(at, n, true);
  }
}
