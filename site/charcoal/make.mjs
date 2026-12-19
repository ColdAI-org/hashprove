// Makes the charcoal of this site, in code: run `node charcoal/make.mjs` to get the same pictures again.
//   rub.png    an area that was filled with charcoal, from top to bottom: the paper shines through in fine specks
//   paper.png  the tooth of empty paper, very faint
// Both repeat without a seam, and both are only transparency: the page gives them their colour.
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

/** Numbers that look random and are the same every time (mulberry32). */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A square of noise with mean 0 and deviation 1, blurred by so many pixels across and down. It wraps around. */
function noise(size, seed, across, down) {
  const random = dice(seed);
  let field = Float64Array.from({ length: size * size }, () => random() - 0.5);
  for (const [sigma, dx, dy] of [[across, 1, 0], [down, 0, 1]]) {
    const reach = Math.ceil(sigma * 3);
    const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)));
    field = field.map((_, at) => {
      const [x, y] = [at % size, Math.floor(at / size)];
      return weights.reduce((sum, w, k) => {
        const [a, b] = [(x + (k - reach) * dx + size) % size, (y + (k - reach) * dy + size) % size];
        return sum + w * field[b * size + a];
      }, 0);
    });
  }
  const deviation = Math.sqrt(field.reduce((sum, v) => sum + v * v, 0) / field.length);
  return field.map((v) => v / deviation);
}

/** A PNG without colour, in four steps of transparency. `height` runs from 0 to 1. */
function png(alphas, height) {
  const size = Math.sqrt(height.length);
  const row = size / 4 + 1;
  const data = Buffer.alloc(size * row);
  height.forEach((v, at) => {
    const step = Math.min(Math.max(Math.round(v * 3), 0), 3);
    data[Math.floor(at / size) * row + 1 + ((at % size) >> 2)] |= step << (6 - 2 * (at % 4));
  });
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4);
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([2, 3], 8); // two bits for each pixel, and a palette
  const parts = { IHDR: head, PLTE: Buffer.alloc(12, 0x80), tRNS: Buffer.from(alphas), IDAT: deflateSync(data, { level: 9 }), IEND: Buffer.alloc(0) };
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), ...Object.entries(parts).map(([type, body]) => chunk(type, body))]);
}

function save(name, alphas, height) {
  const file = png(alphas, height);
  writeFileSync(new URL(`${name}.png`, import.meta.url), file);
  console.log(`${name}.png: ${file.length} bytes`);
}

// Charcoal covers the paper where the hand presses harder than the paper is deep. The specks are never more than a fifth
// paper, so that small text on the area has enough contrast everywhere. A test in test/site.test.mjs works that out.
const tooth = noise(512, 11, 0.45, 1);
const hand = noise(512, 12, 26, 40);
save("rub", [200, 218, 237, 255], tooth.map((v, i) => (v + 0.5 * hand[i] + 2.4) / 1.2));
save("paper", [0, 4, 8, 13], noise(256, 21, 0.8, 0.8).map((v) => (v + 1.3) / 2.6));
