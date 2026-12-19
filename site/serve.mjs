// Serves dist/ on this computer the way Cloudflare Pages does: clean addresses, 404.html, and the headers of _headers.
import { createReadStream, existsSync, readFileSync, statSync, watch } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".vtt": "text/vtt; charset=utf-8", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".json": "application/json" };

export function serve(dist, port) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    const file = [path, `${path}.html`, join(path, "index.html")].map((p) => join(dist, p)).find((p) => existsSync(p) && statSync(p).isFile());
    for (const [name, value] of headersFor(dist, path)) res.setHeader(name, value);
    const found = file ?? join(dist, "404.html");
    res.setHeader("content-type", TYPES[extname(found)] ?? "application/octet-stream");
    // Players ask for parts of a film
    const { size } = statSync(found);
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "") ?? [];
    const start = Number(from ?? 0);
    const end = Math.min(to ? Number(to) : size - 1, size - 1);
    const part = file && from !== undefined && start <= end;
    if (part) res.setHeader("content-range", `bytes ${start}-${end}/${size}`);
    res.writeHead(part ? 206 : file ? 200 : 404);
    createReadStream(found, part ? { start, end } : {}).pipe(res);
  });
  return new Promise((done) => server.listen(port, "127.0.0.1", () => done(server)));
}

/** The rules of a _headers file: a path with * in it, then indented lines. "Name: value" adds a header, and "! Name" takes one away. */
function headersFor(dist, path) {
  const file = join(dist, "_headers");
  if (!existsSync(file)) return [];
  const headers = new Map();
  let applies = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (/^\S/.test(line)) applies = new RegExp(`^${line.trim().split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(path);
    else if (applies) {
      const away = /^\s+!\s*(\S+)$/.exec(line);
      if (away) {
        headers.delete(away[1].toLowerCase());
        continue;
      }
      const [, name, value] = /^\s+([^:]+):\s*(.*)$/.exec(line);
      headers.set(name.toLowerCase(), headers.has(name.toLowerCase()) ? `${headers.get(name.toLowerCase())}, ${value}` : value);
    }
  }
  return headers;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4321);
  const rebuild = async () => {
    const { spawnSync } = await import("node:child_process");
    const { status } = spawnSync(process.execPath, [here("build.mjs")], { stdio: "inherit" });
    console.log(status ? "The build failed." : `Built. http://localhost:${port}`);
  };
  await rebuild();
  await serve(here("dist"), port);
  let timer;
  for (const dir of ["client", "pages", "checker", "static", "charcoal", "fonts", "."]) {
    watch(here(dir), (_, name) => {
      if (!name || /^(dist|node_modules)/.test(name)) return;
      clearTimeout(timer);
      timer = setTimeout(rebuild, 100);
    });
  }
}
