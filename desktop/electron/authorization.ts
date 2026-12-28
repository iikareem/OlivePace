import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

export function authorizationURL(value: string, project: string, callback: string) {
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project)) return false;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  const params = url.searchParams;
  return url.origin === project && !url.username && !url.password && !url.hash &&
    url.pathname === "/auth/v1/authorize" && params.size === 4 &&
    params.get("provider") === "google" && params.get("redirect_to") === callback &&
    params.get("code_challenge_method")?.toLowerCase() === "s256" &&
    /^[a-zA-Z0-9_-]{43}$/.test(params.get("code_challenge") ?? "");
}

// Bind first, then give the exact callback to Supabase's PKCE client. Neither
// OAuth tokens nor the verifier enter the system browser or callback response.
export async function loopback(project: string) {
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project)) throw new Error("Invalid project");
  let callback = "";
  let expectedHost = "";
  let complete: ((code: string) => void) | undefined;
  const finish = (code: string) => {
    clearTimeout(expiry);
    server.close();
    complete?.(code);
    complete = undefined;
  };
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    const path = req.url ?? "";
    if (complete && req.method === "GET" && req.headers.host === expectedHost &&
        path.startsWith("/") && "http://" + expectedHost + path.split("?")[0] === callback) {
      const url = new URL("http://" + expectedHost + path);
      const code = url.searchParams.get("code");
      if (code && /^[a-zA-Z0-9_-]{8,1024}$/.test(code)) {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer", Connection: "close" });
        res.end("Return to OlivePace to finish signing in.");
        finish(code);
        return;
      }
    }
    res.writeHead(404, { Connection: "close" });
    res.end();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Loopback unavailable");
  expectedHost = "127.0.0.1:" + address.port;
  callback = "http://" + expectedHost + "/auth/callback/" + randomUUID().replaceAll("-", "");
  const expiry = setTimeout(() => finish(""), 180000);
  return {
    callback,
    cancel: () => finish(""),
    authorize: async (value: string, open: (url: string) => Promise<void>) => {
      if (!server.listening || complete || !authorizationURL(value, project, callback))
        throw new Error("Invalid sign-in request");
      const pending = new Promise<string>((resolve) => { complete = resolve; });
      try {
        await open(value);
        const code = await pending;
        if (!code) throw new Error("Sign-in expired");
        return code;
      } catch {
        finish("");
        throw new Error("Sign-in interrupted");
      }
    },
  };
}
