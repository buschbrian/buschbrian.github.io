// Serves the site on this computer and saves the frames that a film.mjs draws. Lake Bonneville and Beneath Japan use it too.
// node scripts/where-the-plates-went/record.mjs FRAMES_FOLDER [PORT]
import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url)), [frames, port = 8131] = process.argv.slice(2);
if (!frames) throw new Error("Give the folder for the frames");
await mkdir(frames, { recursive: true });
const types = { ".html": "text/html", ".css": "text/css", ".mjs": "text/javascript", ".js": "text/javascript", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp4": "video/mp4" };
const page = "/projects/where-the-plates-went/";

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost"), path = decodeURIComponent(url.pathname);
    if (request.method === "POST") {
      const name = path.match(/^\/frame\/([\w-]+)$/)?.[1];
      if (!name) return response.writeHead(400).end();
      const parts = [];
      for await (const part of request) parts.push(part);
      await writeFile(join(frames, name + ".jpg"), Buffer.concat(parts));
      return response.writeHead(204).end();
    }
    const file = normalize(path.endsWith("/") ? path + "index.html" : path);
    let body = await readFile(join(root, file));
    // The film asks for two device pixels per CSS pixel, before the page measures its window.
    if (path.endsWith("/") && url.searchParams.has("film")) body = String(body).replace("<head>", '<head><script>Object.defineProperty(window,"devicePixelRatio",{get:()=>2})</script>');
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port + page + "?film#today"));
