// The browser has no Node, so the checker brings stand-ins for the few parts of Node that src uses. They have to do the same.
import assert from "node:assert/strict";
import * as node from "node:crypto";
import { test } from "node:test";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { Buffer as StandIn } from "../checker/node/buffer.js";
import { createHash } from "../checker/node/crypto.js";
import { unzstd } from "../checker/node/zstd.js";

const LARGEST = 5_000_000; // as in src/inscription.js
const pick = (list) => list[node.randomInt(list.length)];

test("Buffer reads and writes text like Node's", () => {
  const texts = ["", "a", "Zürich 漢字 🐜", "\uFEFFx", "lone \ud800 surrogate", "ab cd==ef", "a-b_c+d/", "00ffZZ11", "0g", "=abcd", "YQ", "YQ=", "Y Q = =", "\u0159\u0151", "5\u0341", "\u0141\u0342z"];
  for (let i = 0; i < 300; i++) texts.push(node.randomBytes(node.randomInt(40)).toString(pick(["utf8", "latin1", "hex", "base64", "base64url"])));
  for (const text of texts) {
    for (const encoding of ["utf8", "latin1", "hex", "base64"]) {
      const real = Buffer.from(text, encoding);
      const ours = StandIn.from(text, encoding);
      assert.deepEqual([...ours], [...real], `${encoding}: ${JSON.stringify(text)}`);
      for (const back of ["utf8", "latin1", "hex", "base64"]) assert.equal(ours.toString(back), real.toString(back));
    }
    assert.equal(StandIn.byteLength(text), Buffer.byteLength(text));
  }
  assert.throws(() => StandIn.from("x", "utf16le"), /no encoding/);
});

test("Buffer reads and writes numbers like Node's", () => {
  const real = node.randomBytes(64);
  const ours = StandIn.from(real);
  for (let at = 0; at < 56; at++) {
    for (const read of ["readUInt16BE", "readUInt32BE", "readUInt32LE"]) assert.equal(ours[read](at), real[read](at));
    const big = real.readBigInt64BE(at);
    const writes = [["writeUInt32BE", real.readUInt32BE(at)], ["writeUInt32LE", real.readUInt32BE(at)], ["writeInt32BE", real.readInt32BE(at)], ["writeBigInt64BE", big], ["writeBigUInt64LE", BigInt.asUintN(64, big)]];
    for (const [write, n] of writes) {
      const [a, b] = [Buffer.alloc(64), StandIn.alloc(64)];
      a[write](n, at);
      b[write](n, at);
      assert.deepEqual([...b], [...a], write);
    }
  }
  assert.ok(StandIn.concat([ours.subarray(0, 9), ours.subarray(9)]).equals(real));
  assert.equal(ours.subarray(3, 9).toString("hex"), real.subarray(3, 9).toString("hex"));
});

test("hashes are like Node's", () => {
  for (const kind of ["sha256", "sha384", "blake2b512"]) {
    for (const size of [0, 1, 55, 56, 63, 64, 111, 112, 122, 123, 128, 256, 5000]) {
      const data = node.randomBytes(size);
      const [real, ours] = [node.createHash(kind), createHash(kind)].map((h) => h.update("start").update(data));
      assert.equal(ours.copy().digest("hex"), real.copy().digest("hex"));
      assert.equal(ours.update("end").digest("hex"), real.update("end").digest("hex"));
    }
  }
  assert.throws(() => createHash("md5"), /no hash/);
});

/** Files of many kinds, because each takes another way through the format. */
function* files() {
  const words = "the model proof hash ledger seal receipt 0123 {}:,\" \n".split(" ");
  for (const size of [0, 1, 5, 100, 1_000, 20_000, 140_000, 400_000]) {
    yield Buffer.alloc(size);
    yield node.randomBytes(size);
    yield Buffer.from(Array.from({ length: size / 5 }, () => pick(words)).join(" "));
    yield Buffer.from(Array.from({ length: size }, () => node.randomInt(1 + node.randomInt(12))));
    yield Buffer.from(Array.from({ length: size / 64 }, () => node.createHash("sha256").update(String(node.randomInt(50))).digest("hex")).join(""));
  }
}

test("zstd files unpack like Node's, and so do damaged ones that can still be read", () => {
  let same = 0;
  let damaged = 0;
  for (const file of files()) {
    for (const level of [-5, 1, 3, 10, 19]) {
      const params = { [constants.ZSTD_c_compressionLevel]: level, [constants.ZSTD_c_checksumFlag]: node.randomInt(2) };
      const packed = zstdCompressSync(file, { params });
      assert.ok(Buffer.from(unzstd(packed, LARGEST)).equals(file), `level ${level}, ${file.length} bytes`);
      same++;
      if (packed.length > 30_000) continue;
      for (let i = 0; i < 6; i++) {
        const broken = Buffer.from(packed);
        if (i < 4) broken[node.randomInt(broken.length)] ^= 1 << node.randomInt(8);
        const given = i < 4 ? broken : broken.subarray(0, node.randomInt(broken.length));
        let ours = null;
        let real = null;
        try { ours = Buffer.from(unzstd(given, LARGEST)); } catch {} // prettier-ignore
        try { real = zstdDecompressSync(given, { maxOutputLength: LARGEST }); } catch {} // prettier-ignore
        // Both may make something else of a damaged file, and not the same. src compares its SHA-256 with the ledger's.
        assert.equal(!!ours?.equals(file), !!real?.equals(file), given.toString("hex"));
        damaged++;
      }
    }
  }
  assert.ok(same > 150 && damaged > 500, `${same} files, ${damaged} damaged ones`);
  assert.throws(() => unzstd(zstdCompressSync(Buffer.alloc(LARGEST + 1)), LARGEST));
});
