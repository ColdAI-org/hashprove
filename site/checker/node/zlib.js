// The part of node:zlib that ../../../src uses to read hashinals.
import { Buffer, missing } from "./buffer.js";
import { unzstd } from "./zstd.js";

export const constants = {};
export const zstdCompressSync = () => missing("way to write hashinals");
export const zstdDecompressSync = (file, { maxOutputLength }) => Buffer.from(unzstd(file, maxOutputLength));

// Browsers can unpack brotli, but only while the caller waits, and src does not wait. So the first attempt fails and
// leaves the file here, run.js has it unpacked, and the second attempt finds the result.
export const brotli = { asked: null, limit: 0, unpacked: null };

export function brotliDecompressSync(file, { maxOutputLength }) {
  if (!brotli.unpacked || !Buffer.from(file).equals(brotli.asked)) {
    Object.assign(brotli, { asked: file, limit: maxOutputLength, unpacked: null });
    throw new Error("brotli: not unpacked yet");
  }
  if (brotli.unpacked.length > maxOutputLength) throw new Error("brotli: too large");
  return brotli.unpacked;
}

/** @returns whether this browser knows brotli. A damaged file leaves nothing unpacked. */
export async function unpackBrotli() {
  let unpacker;
  try {
    unpacker = new DecompressionStream("brotli");
  } catch {
    return false;
  }
  const reader = new Blob([brotli.asked]).stream().pipeThrough(unpacker).getReader();
  const parts = [];
  let size = 0;
  try {
    for (let part; size <= brotli.limit && !(part = await reader.read()).done; size += part.value.length) parts.push(part.value);
    brotli.unpacked = Buffer.concat(parts);
    if (size > brotli.limit) reader.cancel();
  } catch {}
  return true;
}
