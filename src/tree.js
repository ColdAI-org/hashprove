// The hash tree behind a seal: many leaves, one root to publish, and for each leaf the path that leads there.
import { randomBytes } from "node:crypto";
import { hash32, reject, sha256 } from "./util.js";

const NODE = Buffer.from([1]); // a leaf begins with other bytes, so neither can pass for the other
const MAX_DEPTH = 20;
const parent = (left, right) => sha256(NODE, left, right);

/**
 * The root of a tree over these leaves, and each one's path. Random leaves fill it up to a power of two, so a path tells
 * the number of leaves only within a range.
 */
export function grow(leaves) {
  let level = [...leaves];
  while (level.length & (level.length - 1)) level.push(randomBytes(32));
  const paths = leaves.map(() => []);
  for (let depth = 0; level.length > 1; depth++) {
    paths.forEach((path, i) => path.push(level[(i >> depth) ^ 1].toString("hex")));
    level = Array.from({ length: level.length / 2 }, (_, i) => parent(level[2 * i], level[2 * i + 1]));
  }
  return { root: level[0].toString("hex"), paths };
}

/** The root that a leaf leads to from its place in a tree. */
export function climb(leaf, { index, path }) {
  const root = path.reduce((node, beside, depth) => {
    const other = Buffer.from(hash32(beside, "a hash in the file"), "hex");
    return (index >> depth) & 1 ? parent(other, node) : parent(node, other);
  }, leaf);
  return root.toString("hex");
}

/** A file of ours that names a place in a tree. */
export function parsePlace(bytes, kind, what) {
  let r;
  try {
    r = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {}
  const sound =
    r?.hashprove === kind &&
    Array.isArray(r.path) &&
    r.path.length <= MAX_DEPTH &&
    Number.isSafeInteger(r.index) &&
    r.index >= 0 &&
    r.index < 2 ** r.path.length;
  return sound ? r : reject(`this is not ${what}`);
}
