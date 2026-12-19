// The open-source work that travels with the site, with its licences in full.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Where a package says that its source is. Some do not say, and then npm's page about it has to do. */
const home = (name, repository) => {
  const at = repository?.url ?? repository ?? `www.npmjs.com/package/${name}`;
  return `https://${/^[\w-]+\/[\w.-]+$/.test(at) ? `github.com/${at}` : at.replace(/^(git\+)?\w+:\/\//, "").replace(/\.git$/, "")}`;
};

const mit = (who) => `MIT License

Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Packages that leave the text of their licence out. Each package.json says that it is MIT, and names the author. */
const MISSING = { uint8arrays: mit("Alex Potsides and the contributors to uint8arrays") };

/**
 * @param bundles for each script: the files that esbuild put into it, from its metafile, and the node_modules folder that they came from
 * @param notice the project's NOTICE, which names everything that it contains as files
 * @param fonts the licence of the fonts
 */
export function licences(bundles, notice, fonts) {
  /** Where each package lies. One package can hold another version of a second one. */
  const places = bundles.flatMap(([inputs, modules]) =>
    Object.keys(inputs)
      .filter((file) => inputs[file].bytesInOutput > 0)
      .map((file) => /^.*?node_modules\/((?:.*node_modules\/)?(?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1])
      .filter(Boolean)
      .map((place) => join(modules, place)),
  );

  const parts = new Map(); // packages of one project share one text, so each text is printed once
  const packages = [...new Set(places)].map((place) => ({ place, ...JSON.parse(readFileSync(join(place, "package.json"), "utf8")) }));
  for (const { place, name, version, license, repository } of packages.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = readdirSync(place).find((f) => /^licen[cs]e([.-]\w+)?(\.\w+)?$/i.test(f));
    const text = file ? readFileSync(join(place, file), "utf8").trim() : (MISSING[name] ?? `(${name} names its licence, and does not print it.)`);
    const who = `${name} ${version} (${license}): ${home(name, repository)}`;
    if (!parts.get(text)?.includes(who)) parts.set(text, [...(parts.get(text) ?? []), who]);
  }

  const rule = "-".repeat(100);
  const all = [...[...parts].map(([text, who]) => [who.join("\n"), text]), ["The fonts: Barlow and Geist Mono, cut down to the characters that this website needs", fonts]];
  return `Open-source licences

This website and the checker on it are HashProve's own work, under the Apache License 2.0
(http://www.apache.org/licenses/LICENSE-2.0). They contain work by other people, listed here: first what HashProve contains as
files, in the words of its NOTICE, then the packages in the checker and in the page that seals texts, and then the fonts.

${rule}
NOTICE
${rule}

${notice.trim()}

${all.map(([what, text]) => `${rule}\n${what}\n${rule}\n\n${text.trim()}\n`).join("\n")}`;
}
