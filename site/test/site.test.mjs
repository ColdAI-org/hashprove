// What the pages say and load, checked on a fresh build: before launch, after it, and in between, when the contracts are still missing.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseBundle } from "../../src/bundle.js";
import { network } from "../../src/hedera.js";
import { FILM, site } from "../build.mjs";
import config from "../config.js";
import { NOT_ANT } from "../pages/parts.js";
import { commitmentIn, regionsOf } from "../regions.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const work = mkdtempSync(join(tmpdir(), "hashprove-site-"));
after(() => rmSync(work, { recursive: true, force: true }));

const today = join(work, "today");
const between = join(work, "between");
const later = join(work, "later");
const none = { contact: null, npm: false, github: null, audit: null, untried: "A real HashPack", security: null, walletconnect: null, contract: null };
const early = { ...config, ...none, ants: { ...config.ants, contract: null, token: null, vote: null, voteId: null, opensAt: null } };
await site(early, today);
await site({ ...early, npm: true, walletconnect: "0123456789abcdef0123456789abcdef" }, between);
await site(
  {
    ...config,
    contact: { who: "Somebody, Some Street 1, Some Town", mail: "hello@example.com" },
    npm: true,
    github: "https://github.com/OWNER/hashprove",
    audit: { by: "Somebody", report: "https://example.com/report.pdf" },
    untried: null,
    security: "mailto:security@example.com",
    walletconnect: "0123456789abcdef0123456789abcdef",
    contract: "0x1111111111111111111111111111111111111111",
    ants: { ...config.ants, contract: `0x${"2".repeat(40)}`, token: "0.0.7654321", vote: `0x${"3".repeat(40)}`, voteId: "0.0.7654322", opensAt: 1_798_416_000 },
  },
  later,
);

const filesIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const PAGES = ["index.html", "seal.html", "miners.html", "ants.html", "fund.html", "privacy.html", "404.html", ...(existsSync(FILM) ? ["film.html"] : [])];
const read = (dir, name) => readFileSync(join(dir, name), "utf8");
const all = (text, pattern) => Array.from(text.matchAll(pattern), (m) => m[1]);
const words = (page) => page.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** What somebody copies from a page: the text of an element without its tags. */
const copied = (markup) => markup.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]);
const CLI = here("../../src/cli.js");
const help = spawnSync(process.execPath, [CLI, "help"], { encoding: "utf8" }).stdout;

test("the parts of a proof are where src finds them", () => {
  for (const name of ["full-size", "small", "small-1.1.1"]) {
    const file = readFileSync(here(`../../fixtures/${name}/bundle.bin`));
    const bundle = parseBundle(file);
    for (const bytes of [file, bundle.compact]) {
      assert.equal(commitmentIn(bytes), bundle.commitment);
      assert.equal(regionsOf(bytes.length).reduce((n, [size]) => n + size, 0), bytes.length);
    }
  }
  assert.ok(!regionsOf(641));
});

test("every link leads somewhere, and nothing is loaded from elsewhere", () => {
  for (const dir of [today, later]) {
    for (const name of PAGES) {
      const page = read(dir, name);
      const ids = new Set(all(page, /\sid="([^"]+)"/g));
      assert.equal(ids.size, all(page, /\sid="([^"]+)"/g).length, `${name}: an id is there twice`);
      for (const to of all(page, /<a[^>]*\shref="([^"]+)"/g)) {
        if (/^(https:\/\/|mailto:)/.test(to)) continue;
        const [path, id] = to.split("#");
        const target = path === "" ? name : ["", ".html", "index.html"].map((end) => path.slice(1) + end).find((p) => p && existsSync(join(dir, p)));
        assert.ok(target, `${name} links to ${to}`);
        if (id) assert.ok(new Set(all(read(dir, target), /\sid="([^"]+)"/g)).has(id), `${name} links to ${to}`);
      }
      const loaded = [...all(page, /<(?:script|img)[^>]*\ssrc="([^"]+)"/g), ...all(page, /<link rel="(?!canonical)[^>]*\shref="([^"]+)"/g)];
      for (const file of loaded) assert.ok(file.startsWith("/") && existsSync(join(dir, file)), `${name} loads ${file}`);
      for (const id of all(page, /\s(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g).flatMap((v) => v.split(" "))) assert.ok(ids.has(id), `${name}: nothing has the id ${id}`);
      assert.doesNotMatch(page, /\sstyle=|<style|\son\w+=|javascript:/, "the policy in _headers forbids this");
    }
    const css = read(dir, /style-\w+\.css/.exec(readdirSync(join(dir, "assets")).join(" "))[0].replace(/^/, "assets/"));
    for (const file of all(css, /url\(["']?([^"')]+)/g)) assert.ok(file.startsWith("#") || existsSync(join(dir, file)), file);
  }
});

test("headings make an outline", () => {
  for (const name of PAGES) {
    const levels = all(read(today, name), /<h([1-6])[\s>]/g).map(Number);
    assert.equal(levels.filter((l) => l === 1).length, 1);
    levels.reduce((before, level) => (assert.ok(level <= before + 1, `${name}: h${level} after h${before}`), level), 0);
  }
});

test("search engines can show every title and description in full, and no two pages have the same", () => {
  const listed = PAGES.map((name) => [name, read(today, name)]).filter(([, page]) => !page.includes('name="robots"'));
  assert.equal(listed.length, all(read(today, "sitemap.xml"), /<loc>(.*?)<\/loc>/g).length, "the sitemap has the same pages");
  for (const [field, most] of [[/<title>(.*?)<\/title>/g, 60], [/name="description" content="(.*?)"/g, 160]]) {
    const texts = listed.map(([name, page]) => [name, words(all(page, field)[0])]);
    for (const [name, text] of texts) assert.ok(text.length > 10 && text.length <= most, `${name}: ${text.length} characters, at most ${most}`);
    assert.equal(new Set(texts.map(([, text]) => text)).size, texts.length);
  }
});

test("nothing is left empty or broken", () => {
  for (const dir of [today, later]) {
    for (const name of [...PAGES, "llms.txt", "llms-full.txt", "licences.txt", "sitemap.xml"]) {
      const text = words(read(dir, name));
      assert.doesNotMatch(text, /undefined|\[object|NaN|\$\{/, name);
    }
  }
});

test("a proof has one size wherever people read about it, and 640 is explained once", () => {
  const file = readFileSync(join(today, "example.bin"));
  assert.equal(file.length, 484);
  assert.deepEqual(file, parseBundle(readFileSync(here("../../fixtures/full-size/bundle.bin"))).compact);
  const page = read(today, "index.html");
  assert.deepEqual(Buffer.from(all(page, /<i>([0-9a-f]{2})<\/i>/g).join(""), "hex"), file, "the picture is the file");
  for (const name of [...PAGES, "llms.txt", "llms-full.txt"]) {
    const sizes = all(read(today, name).replace(/\s+/g, " "), /\b(\d+(?: or \d+)?) bytes\b/g).filter((size) => /640/.test(size));
    assert.deepEqual(sizes, { "index.html": ["484 or 640"], "llms.txt": ["640"], "llms-full.txt": ["640"] }[name] ?? [], name);
  }
});

test("the command on the first page prints what the page says", () => {
  const page = read(today, "index.html");
  const command = copied(/<code id="cli">([\s\S]*?)<\/code>/.exec(page)[1]);
  const shown = copied(/The command prints:<\/p>\s*<pre class="plain"><code>([\s\S]*?)<\/code>/.exec(page)[1]);
  // The page's own words, with this package in place of the one on npm, and this build in place of the website.
  const empty = join(work, "somebody");
  mkdirSync(empty);
  const script = `curl() { cp "$DIST/\${2##*/}" .; }\nnpx() { shift; "$NODE" "$CLI" "$@"; }\n${command}`;
  const { stdout, status } = spawnSync("sh", ["-c", script], { cwd: empty, encoding: "utf8", env: { PATH: process.env.PATH, NODE: process.execPath, CLI, DIST: today } });
  assert.equal(status, 0);
  assert.equal(stdout.trim(), shown);
  assert.match(shown, /^PASSED/m);
});

test("the agents' files name the tools that the MCP server has", (t) => {
  if (!/^ {2}mcp\b/m.test(help)) return t.skip("this package has no `hashprove mcp` yet");
  const about = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } };
  const calls = [{ id: 1, method: "initialize", params: about }, { method: "notifications/initialized" }, { id: 2, method: "tools/list" }];
  const input = calls.map((call) => JSON.stringify({ jsonrpc: "2.0", ...call }) + "\n").join("");
  const { stdout } = spawnSync(process.execPath, [CLI, "mcp", "--network", "mainnet"], { input, encoding: "utf8", timeout: 60_000 });
  const { tools } = stdout.trim().split("\n").map((line) => JSON.parse(line)).find(({ id }) => id === 2).result;
  for (const name of ["llms.txt", "llms-full.txt"]) {
    const section = read(today, name).split("## As an MCP server")[1].split("\n## ")[0];
    assert.deepEqual(all(section, /^- `(\w+)`/gm).sort(), tools.map((tool) => tool.name).sort(), name);
  }
});

test("no file names a folder of this computer, or its owner beyond the contact that the project publishes", () => {
  let name = "";
  try {
    name = execFileSync("id", ["-F"], { encoding: "utf8" }); // the full name, on a Mac
  } catch {}
  const secrets = [homedir(), userInfo().username, ...name.trim().split(/\s+/)].filter((s) => s.length > 3 && s !== "root");
  const sources = filesIn(here("..")).filter((f) => !/\/(node_modules|dist)\//.test(f));
  for (const file of [...filesIn(today), ...filesIn(later), ...sources]) {
    const text = readFileSync(file, "latin1").toLowerCase().replaceAll(config.contact?.mail.toLowerCase() ?? "\0", "");
    for (const secret of [...secrets, "/users/", "scratch-workspaces"]) {
      if (file === fileURLToPath(import.meta.url) && !secrets.includes(secret)) continue;
      assert.ok(!text.includes(secret.toLowerCase()), `${file} contains something private`);
    }
  }
});

test("what works only after launch says so, and stops saying so", () => {
  const blocks = (page) => page.match(/<figure class="code[\s\S]*?<\/figure>/g);
  for (const block of blocks(read(today, "index.html"))) {
    assert.equal(block.includes("From launch"), /npx|from &quot;hashprove/.test(block), block);
  }
  assert.match(words(read(today, "index.html")), /Not yet live on Hedera/);
  assert.equal(all(read(today, "seal.html"), /data-project="([^"]*)"/g)[0], "");
  assert.match(words(read(today, "seal.html")), /From launch/);
  assert.match(read(today, "llms.txt"), /not published yet/);
  assert.equal(read(today, "privacy.html").match(/To be filled in before launch/g).length, 2);
  for (const name of [...PAGES, "llms.txt", "llms-full.txt"]) {
    assert.doesNotMatch(words(read(later, name)), /from launch|not yet|at launch|does not exist yet|only from\s+launch|before launch/i, name);
  }
  const launched = read(later, "index.html");
  for (const there of ["https://github.com/OWNER/hashprove", "0x1111111111111111111111111111111111111111", "mailto:security@example.com"]) assert.ok(launched.includes(there), there);
  assert.ok(read(later, "ants.html").includes("0.0.7654321"));
  for (const there of ["Some Street 1", "mailto:hello@example.com"]) assert.ok(read(later, "privacy.html").includes(there), there);
  assert.equal(all(read(later, "seal.html"), /data-project="([^"]*)"/g)[0], "0123456789abcdef0123456789abcdef");
});

test("Cloudflare may change nothing in the pages, and browsers keep the files in /assets for good", () => {
  const rules = read(today, "_headers");
  assert.match(rules, /^\/\*\n {2}Cache-Control: public, max-age=0, must-revalidate, no-transform$/m);
  assert.match(rules, /^\/assets\/\*\n {2}! Cache-Control\n {2}Cache-Control: public, max-age=31536000, immutable$/m, "without the first line, both values would be sent");
});

test("without our contracts, the pages say what works already, and what does not", () => {
  for (const name of PAGES) assert.match(words(read(between, name)), /You can check and seal now\. The rest comes at launch\./, name);
  assert.match(read(between, "llms.txt"), /^Status: You can check and seal now/m);
  const first = words(read(between, "index.html"));
  for (const said of [/Sealing a text with HashPack is open/, /Our contract on Hedera’s main network: not there yet/, /hashprove contract compares [^.]*\. From launch/]) assert.match(first, said);
  assert.equal(first.match(/From launch/g).length, 1);
  assert.match(words(read(between, "ants.html")), /How to earn it From launch/);
  for (const name of ["seal.html", "fund.html"]) assert.doesNotMatch(words(read(between, name)), /From launch/, name);
});

test("the known limits stand at the bottom, and name an audit only when there is one", () => {
  const limits = (dir) => words(read(dir, "index.html").split('id="known-limits"')[1]);
  assert.match(limits(today), /cannot tell which model wrote a text that comes without a proof.*That includes ChatGPT and Claude/);
  assert.ok(!read(today, "index.html").split('id="known-limits"')[1].split("</section>").slice(1).join("").includes("<section"), "the last section");
  for (const dir of [today, later]) {
    for (const limit of [/Nobody can repair/i, /false proof/i, /FlashProve 0\.16/, /FlashProve 2/, /\$ANTS/]) assert.match(limits(dir), limit);
  }
  const NOBODY = /nobody outside the project has audited/i;
  for (const name of ["index.html", "seal.html", "ants.html", "fund.html", "privacy.html"]) {
    assert.match(words(read(today, name)), NOBODY, name);
    assert.doesNotMatch(words(read(later, name)), NOBODY, name);
    assert.match(read(today, name), /href="\/?#known-limits"/, name);
  }
  for (const name of ["llms.txt", "llms-full.txt"]) {
    assert.match(read(today, name).replace(/\s+/g, " "), NOBODY, name);
    assert.doesNotMatch(read(later, name).replace(/\s+/g, " "), NOBODY, name);
  }
  assert.match(limits(today), /A real HashPack/);
});

test("pages name only commands and options that exist", () => {
  for (const name of [...PAGES, "llms.txt", "llms-full.txt"]) {
    const text = words(read(later, name)).replaceAll("&lt;", "<").replaceAll("&gt;", ">");
    for (const command of all(text, /(?:npx (?:-y )?|\s)hashprove ((?:mine |text )?[a-z]+)(?= [<[\w./-])/g)) {
      const known = command === "mcp" || new RegExp(`^ {2}${command}\\b`, "m").test(help);
      if (/^(checks|check|is|contains|adds|has|recomputes|does|in|knows|itself)$/.test(command) && !known) continue; // a sentence
      assert.ok(known, `${name}: hashprove ${command}`);
    }
    const own = text.replaceAll("claude mcp add --scope user ", ""); // an option of Claude Code. Without it, only one folder gets the tools
    for (const option of all(own, /\s(--[a-z][a-z-]+)/g)) assert.ok(help.includes(option), `${name}: ${option}`);
    if (/claude mcp add/.test(text)) assert.notEqual(own, text, `${name}: "claude mcp add" needs "--scope user"`);
  }
});

test("$ANTS: the numbers are the contract's, and no page leaves out what it is not", () => {
  const contract = readFileSync(here("../../contracts/AntsMine.sol"), "utf8");
  const constant = (name) => Number(new RegExp(`constant ${name} = ([\\d_]+)`).exec(contract)[1].replaceAll("_", ""));
  const { maxSupply, quarterDays, fullDay, commission, cut } = config.ants;
  assert.deepEqual([maxSupply, quarterDays, fullDay, commission * 1e10, 100 / cut], ["MAX_SUPPLY", "QUARTER", "FULL_DAY", "COMMISSION", "CUT"].map(constant));
  for (const name of ["index.html", "ants.html", "miners.html", "llms-full.txt"]) {
    const said = words(read(today, name)); // whoever reads about the one hears about the other
    for (const part of [`$${commission}`, `${cut}% of`]) assert.ok(said.includes(part), `${name}: ${part}`);
  }
  const pot = (quarter) => Number(((BigInt(maxSupply) * 10n ** 8n) >> BigInt(quarter)) / BigInt(quarterDays)) / 1e8;
  for (const name of ["ants.html", "llms-full.txt"]) {
    const text = words(read(today, name)).split("## $ANTS").at(-1);
    for (const n of [maxSupply.toLocaleString("en-US"), pot(1).toLocaleString("en-US", { maximumFractionDigits: 2 }), (pot(1) / fullDay).toFixed(2), `$${commission}`]) assert.ok(text.includes(n), `${name}: ${n}`);
    assert.match(text, /not an investment/);
    assert.doesNotMatch(text, /\b(price|profit|buy|sell|trad(e|ing)|exchange|listing|airdrop|yield|returns?)\b/i);
  }
  const vote = readFileSync(here("../../contracts/AntsVote.sol"), "utf8");
  const days = (name) => Number(new RegExp(`constant ${name} = (\\d+)`).exec(vote)[1]);
  const [voting, notice] = [days("VOTING"), days("NOTICE")];
  const rules = words(read(today, "ants.html"));
  for (const rule of [`yes for ${voting - days("LAST_WORD")} days and no for ${voting}`, `counts from ${notice} days`, `at least ${(voting + notice) / 7} weeks`]) assert.ok(rules.includes(rule), rule);
  assert.equal(days("QUORUM"), 10);
  assert.match(rules, /at least a tenth of all/);
  for (const dir of [today, later]) {
    for (const name of [...PAGES, "llms.txt", "llms-full.txt"]) {
      const text = words(read(dir, name)).replaceAll("’", "'");
      if (text.includes("$ANTS")) assert.ok(text.includes(NOT_ANT.replaceAll("’", "'")), name);
    }
    assert.doesNotMatch(words(read(dir, "ants.html")), /mine (launch|collect|propose|drop)/); // the project's own job
  }
});

test("the policy lets pages talk to the two public mirror nodes and the website itself, and to nobody else", () => {
  const policy = Object.fromEntries(/Content-Security-Policy: (.*)/.exec(read(today, "_headers"))[1].split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));
  assert.deepEqual(policy["connect-src"], ["'self'", ...["mainnet", "testnet"].map((name) => network(name).mirrors[0])]);
  assert.ok(read(today, "fund.html").includes(`data-mirror="${network("mainnet").mirrors[0]}"`));
  assert.deepEqual(policy["default-src"], ["'none'"]);
  const others = Object.entries(policy).filter(([name]) => name !== "connect-src").flatMap(([, sources]) => sources);
  assert.deepEqual([...new Set(others)].sort(), ["'none'", "'self'"]);
  for (const line of read(today, "_headers").split("\n")) assert.ok(line.length <= 2000, "Cloudflare reads no longer lines");
});

test("the film comes from this website, has captions, and fits into what Cloudflare takes", (t) => {
  if (!existsSync(FILM)) return t.skip("the film is not in the repository");
  assert.ok(statSync(FILM).size < 25 * 1024 * 1024, "Cloudflare Pages takes files of up to 25 MiB");
  const page = read(later, "film.html");
  const [, captions] = [/<source src="([^"]+)" type="video\/mp4"/, /<track kind="captions"[^>]*\ssrc="([^"]+)"/, /\sposter="([^"]+)"/].map((pattern) => {
    const [, path] = pattern.exec(page);
    assert.ok(existsSync(join(later, path)), path);
    return path;
  });
  assert.match(read(later, captions), /^WEBVTT\n\n\d\d:\d\d:\d\d\.\d{3} --> /);
  for (const policy of all(read(later, "_headers"), /^ {2}Content-Security-Policy: (.*)$/gm)) assert.match(policy, /; media-src 'self';/);
  // People get the link from us
  assert.match(page, /<meta name="robots" content="noindex">/);
  for (const name of [...PAGES, "sitemap.xml", "llms.txt"]) if (name !== "film.html") assert.doesNotMatch(read(later, name), /(href="|hashprove\.dev)\/film\b/, name);
});

test("only /seal and /miners may also talk to WalletConnect", () => {
  // Cloudflare joins two policies with a comma, and a browser then keeps to both. So the second rule has to take the first away.
  const headers = read(today, "_headers");
  const [everywhere, ...exceptions] = all(headers, /^ {2}Content-Security-Policy: (.*)$/gm);
  assert.equal(exceptions.length, 2);
  for (const path of ["/seal", "/miners"]) {
    assert.ok(headers.includes(`\n${path}\n  ! Content-Security-Policy\n  Content-Security-Policy: ${exceptions[0]}\n`), path);
    assert.ok(headers.indexOf(`\n${path}\n`) > headers.indexOf("\n/*\n"), "Cloudflare goes through the rules in this order");
  }
  assert.equal(exceptions[0].replace(" wss://relay.walletconnect.org", "").replace(" frame-src https://verify.walletconnect.org;", ""), everywhere);
  assert.doesNotMatch(everywhere, /walletconnect/);
  const open = PAGES.filter((name) => read(later, name).includes("data-project="));
  assert.deepEqual(open, ["seal.html", "miners.html"], "the pages that connect a wallet are those with the exception");
});

test("text has enough contrast, in both themes and on the roughest charcoal", () => {
  const css = readFileSync(here("../client/style.css"), "utf8");
  const scene = (start) => Object.fromEntries(Array.from(css.slice(css.indexOf(start)).split("}")[0].matchAll(/--(\w+): (#\w{6});/g), ([, name, color]) => [name, color]));
  const light = scene(':root {\n  --ground');
  const dark = scene('[data-state="passed"] .below,');
  const png = readFileSync(here("../charcoal/rub.png"));
  const at = png.indexOf("tRNS");
  const thinnest = Math.min(...png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4))) / 255;

  const channels = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const light_ = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => ((x) => (Math.max(...x) + 0.05) / (Math.min(...x) + 0.05))([a, b].map(light_));
  for (const [paper, coal] of [[light, dark], [dark, light]]) {
    const [ground, lit, ink, soft, edge] = ["ground", "lit", "ink", "soft", "edge"].map((name) => channels(paper[name]));
    for (const under of [ground, lit]) {
      for (const text of [ink, soft]) assert.ok(contrast(text, under) >= 4.5);
      assert.ok(contrast(edge, under) >= 3, "the outline of a field");
      const speck = channels(coal.ground).map((v, i) => v * thinnest + under[i] * (1 - thinnest));
      for (const text of ["ink", "soft"]) assert.ok(contrast(channels(coal[text]), speck) >= 4.5, `${text} on charcoal`);
    }
  }
});
