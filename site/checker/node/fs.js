// A file system in memory: the files of the package that src reads, and whatever the visitor picked.
import packaged from "package-files";
import { Buffer } from "./buffer.js";

// build.mjs tells every file of src that it lives here (import.meta.url).
const ROOT = "file:///hashprove/";
const picked = new Map();

export const mount = (path, bytes) => picked.set(path, bytes);
export const clear = () => picked.clear();

const gone = (path) => Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: "ENOENT" });

export function readFileSync(path, encoding) {
  const name = String(path);
  const text = name.startsWith(ROOT) ? packaged[name.slice(ROOT.length)] : undefined;
  const bytes = text === undefined ? picked.get(name) : text;
  if (bytes === undefined) throw gone(name);
  const file = Buffer.from(bytes);
  return encoding ? file.toString(encoding) : file;
}

export function readdirSync(path) {
  const inside = [...picked.keys()].filter((name) => name.startsWith(`${path}/`));
  if (!inside.length) throw gone(path);
  return [...new Set(inside.map((name) => name.slice(path.length + 1).split("/")[0]))];
}

/** Every picked file lies in a flat list, so there are no folders to find. */
export function statSync(path, { throwIfNoEntry = true } = {}) {
  if (picked.has(path)) return { isFile: () => true, isDirectory: () => false };
  if (throwIfNoEntry) throw gone(path);
}
