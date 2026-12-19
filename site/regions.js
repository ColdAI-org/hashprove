// What each byte of a proof file is for, in order: [how many bytes, part, in words]. The layout is the one that
// ../src/bundle.js reads, and test/site.test.mjs holds the two together.
const COMMITMENT = [32, "values", "It belongs to the model’s commitment."];
const VALUES = [
  [4, "layout", "It belongs to the name of the format, FPV1."],
  [2, "layout", "It belongs to the version of the format."],
  [2, "layout", "It is always zero."],
  [1, "values", "It is the verdict, and 01 means YES."],
  [1, "layout", "It is always zero."],
  [2, "values", "It says whether the checking program ran to its end. Zero means yes."],
  [4, "values", "It says whether FlashProve’s check ended without an error. Zero means yes."],
  COMMITMENT,
  [32, "values", "It belongs to a digest of what was checked."],
  [32, "values", "It belongs to a digest of the result."],
  [16, "layout", "It is always zero."],
];
const PROOF = [356, "proof", "It belongs to the zero-knowledge proof."];

const COMPACT = [...VALUES, PROOF];
const STANDARD = [
  [32, "layout", "It says where the values start."],
  [32, "layout", "It says where the zero-knowledge proof starts."],
  [32, "layout", "It says how long the values are."],
  ...VALUES,
  [32, "layout", "It says how long the zero-knowledge proof is."],
  PROOF,
  [28, "layout", "It is filler, and always zero."],
];
export const regionsOf = (size) => ({ 640: STANDARD, 484: COMPACT })[size];

/** The model that a proof names, as hex. This reads it and checks nothing. */
export function commitmentIn(bytes) {
  const regions = regionsOf(bytes.length);
  const at = regions.slice(0, regions.indexOf(COMMITMENT)).reduce((sum, [size]) => sum + size, 0);
  return Array.from(bytes.subarray(at, at + 32), (b) => b.toString(16).padStart(2, "0")).join("");
}
