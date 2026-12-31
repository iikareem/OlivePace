// An official build brings the OlivePace server along. A person can use their own instead,
// saved where desktop/client.ts keeps a project, and go back. client.ts reads the server that
// comes with the build from process.env, which build.mjs points at olivepaceServer.
type Server = { url: string; key: string };
declare const OLIVEPACE_SERVER: Server;
declare global {
  var olivepaceServer: Server;
}

const own = "olivepace:project:v1";

export function usesOwnServer() {
  try {
    return !!OLIVEPACE_SERVER.url && localStorage.getItem(own) !== null;
  } catch {
    return false;
  }
}

export function leaveOwnServer() {
  localStorage.removeItem(own);
  location.reload();
}

globalThis.olivepaceServer = usesOwnServer() ? { url: "", key: "" } : OLIVEPACE_SERVER;
