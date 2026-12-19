// Writes the whole site into dist/. The checker is the project's own src/check.js, bundled for browsers.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { parseBundle } from "../src/bundle.js";
import { ants } from "./pages/ants.js";
import { film } from "./pages/film.js";
import { fund } from "./pages/fund.js";
import { home } from "./pages/home.js";
import { licences } from "./pages/licences.js";
import { llms, llmsFull } from "./pages/llms.js";
import { miners } from "./pages/miners.js";
import { missing } from "./pages/missing.js";
import { privacy } from "./pages/privacy.js";
import { sealing } from "./pages/seal.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const TARGET = ["chrome109", "safari16", "firefox115"];

/** The film is too big for the repository, so a copy of it builds the site without /film. */
export const FILM = here("film/hashprove-film.mp4");

/** What src/check.js reads from the package while it runs, and does not import. It travels inside the checker. */
const PACKAGE_FILES = ["vendor/flashprove2/plans.json"];

/** How to bundle src/check.js for browsers: the same code, with stand-ins for the parts of Node that it uses. */
export const CHECKER = {
  platform: "browser",
  alias: Object.fromEntries(["fs", "crypto", "zlib", "path"].map((m) => [`node:${m}`, here(`checker/node/${m}.js`)])),
  inject: [here("checker/node/global.js")],
  define: {
    "import.meta.url": JSON.stringify("file:///hashprove/src/module.js"),
    "process.env": "{}",
  },
  plugins: [
    {
      name: "package-files",
      setup(b) {
        b.onResolve({ filter: /^package-files$/ }, () => ({ path: "package-files", namespace: "package-files" }));
        b.onLoad({ filter: /.*/, namespace: "package-files" }, () => ({
          contents: JSON.stringify(Object.fromEntries(PACKAGE_FILES.map((f) => [f, readFileSync(here(`../${f}`), "utf8")]))),
          loader: "json",
        }));
      },
    },
  ],
};

/** How to bundle client/wallet.js. It talks to WalletConnect's server and to nobody else: no statistics, and no pictures. */
export const WALLET = { platform: "browser", define: { "process.env.NODE_ENV": JSON.stringify("production") } };

/** One of the project's two example proofs, in its short form. The padding of the long one is for contracts only. */
const example = (name) => {
  const { commitment_id, vkey } = JSON.parse(readFileSync(here(`../fixtures/${name}/summary.json`), "utf8"));
  const programs = JSON.parse(readFileSync(here("../src/programs.json"), "utf8"));
  return {
    file: parseBundle(readFileSync(here(`../fixtures/${name}/bundle.bin`))).compact,
    commitment: commitment_id.slice(2),
    program: Object.keys(programs).find((p) => `0x${programs[p].vkey}` === vkey),
  };
};

export async function site(config, dist) {
  rmSync(dist, { recursive: true, force: true });
  const write = (path, content) => {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), content);
  };
  /** Files in /assets carry a hash of their content, so that browsers may keep them for good. */
  const asset = (name, content) => {
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 10);
    const path = `/assets/${name.replace(/(?=\.\w+$)/, `-${hash}`)}`;
    write(path, content);
    return path;
  };
  const bundle = async (options) => {
    const { outputFiles, metafile } = await build({ bundle: true, format: "esm", target: TARGET, ...options, write: false, minify: true, metafile: true, legalComments: "none" });
    return { code: outputFiles.at(-1).contents, inputs: Object.values(metafile.outputs).at(-1).inputs };
  };

  /** Fonts and pictures that the style sheet names become assets too. */
  const fonts = [];
  const files = (b) =>
    b.onResolve({ filter: /\.(woff2|png)$/ }, ({ path, resolveDir }) => {
      const at = asset(basename(path), readFileSync(join(resolveDir, path)));
      if (at.endsWith(".woff2")) fonts.push(at);
      return { path: at, external: true };
    });

  const banner = { js: `/* Licences: ${config.url}/licences.txt */` };
  const checker = await bundle({ ...CHECKER, entryPoints: [here("checker/worker.js")], banner });
  const wallet = await bundle({ ...WALLET, entryPoints: [here("client/wallet.js")], banner });
  // The page loads both only when somebody needs them.
  const define = { CHECKER: JSON.stringify(asset("checker.js", checker.code)), WALLET: JSON.stringify(asset("wallet.js", wallet.code)) };
  const assets = {
    page: asset("page.js", (await bundle({ entryPoints: [here("client/page.js")], define, external: ["/assets/*"] })).code),
    style: asset("style.css", (await bundle({ entryPoints: [here("client/style.css")], plugins: [{ name: "files", setup: files }] })).code),
    logo: asset("ants.svg", readFileSync(here("../assets/ants.svg"))),
    film: existsSync(FILM) && {
      video: asset("film.mp4", readFileSync(FILM)),
      poster: asset("film.jpg", readFileSync(here("film/poster.jpg"))),
      captions: asset("film.vtt", readFileSync(here("film/captions.vtt"))),
    },
    fonts,
  };

  const full = example("full-size");
  write("example.bin", full.file);
  const cli = (...args) => spawnSync(process.execPath, [here("../src/cli.js"), ...args], { encoding: "utf8" }).stdout.trim();
  const proof = [join(dist, "example.bin"), "--program", full.program]; // the file that visitors get
  const facts = {
    example: full,
    other: example("small"),
    programs: JSON.parse(readFileSync(here("../src/programs.json"), "utf8")),
    help: cli("help"),
    output: cli("check", ...proof, "--commitment", full.commitment),
    json: {
      passed: cli("check", ...proof, "--commitment", full.commitment, "--json"),
      failed: cli("check", ...proof, "--commitment", example("small").commitment, "--json"),
      undecided: cli("check", ...proof, "--json"),
    },
  };
  const logo = readFileSync(here("../assets/ants.svg"), "utf8");
  const pages = {
    "index.html": home(config, { ...facts, assets }),
    "ants.html": ants(config, { assets, help: facts.help, logo }),
    "miners.html": miners(config, { assets, programs: facts.programs, logo }),
    "seal.html": sealing(config, { assets }),
    "fund.html": fund(config, { assets }),
    "privacy.html": privacy(config, { assets }),
    "404.html": missing(config, { assets }),
    ...(assets.film && { "film.html": film(config, { assets }) }),
    "llms.txt": llms(config, facts),
    "llms-full.txt": llmsFull(config, facts),
    "licences.txt": licences([[checker.inputs, here("../node_modules")], [wallet.inputs, here("node_modules")]], readFileSync(here("../NOTICE"), "utf8"), readFileSync(here("fonts/OFL.txt"), "utf8")),
    "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${config.url}/sitemap.xml\n`,
    "sitemap.xml": `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/seal", "/miners", "/ants", "/privacy"].map((path) => `<url><loc>${config.url}${path}</loc></url>`).join("")}</urlset>\n`,
  };
  for (const [path, page] of Object.entries(pages)) write(path, String(page));
  cpSync(here("static"), dist, { recursive: true });

  // What browsers ask for when they show a file without a page around it, such as llms.txt: the PNG, in the box of an .ico.
  const png = readFileSync(here("static/favicon.png"));
  const box = Buffer.from([0, 0, 1, 0, 1, 0, 48, 48, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
  box.writeUInt32LE(png.length, 14);
  write("favicon.ico", Buffer.concat([box, png]));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: config } = await import("./config.js");
  await site(config, here("dist"));
  const { contact, npm, github, security, walletconnect, contract, ants } = config;
  const open = Object.entries({ contact, npm, github, security, walletconnect, contract, "ants.token": ants.token }).filter(([, value]) => !value);
  if (!existsSync(FILM)) console.warn("site/film/hashprove-film.mp4 is missing, so there is no /film. People have links to it: do not put this build online.");
  if (open.length) console.warn(`The pages still say "not yet" about these values of config.js: ${open.map(([name]) => name).join(", ")}`);
}
