import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, join } from "node:path";

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".svg": "image/svg+xml" };

export function serve(dir: string) {
  return new Promise<{ server: Server; port: number }>((done) => {
    const server = createServer(async (request, response) => {
      const raw = (request.url ?? "/").split("?")[0] || "/";
      const path = join(dir, decodeURIComponent(raw.replace(/^\//, "") || "index.html"));
      try {
        const body = await readFile(path);
        response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end();
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      done({ server, port: typeof address === "object" && address ? address.port : 0 });
    });
  });
}
