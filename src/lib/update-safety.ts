interface WorkspaceState {
  status: string;
  pending: boolean;
  data?: { clock: unknown };
}

export function canReplaceWorkspace(view: WorkspaceState, busy: boolean) {
  // A paused clock and a running break both belong to a live session.
  return !busy && view.status === "synced" && !view.pending && view.data?.clock === null;
}

export type UpdateClient = {
  id: string;
  postMessage: (message: { type: string }, ports: MessagePort[]) => void;
};

function ask(client: UpdateClient, timeout: number) {
  return new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => done(false), timeout);
    function done(ready: boolean) {
      clearTimeout(timer);
      port1.close();
      resolve(ready);
    }
    port1.onmessage = (reply) => done(reply.data === true);
    try {
      client.postMessage({ type: "olivepace:can-update" }, [port2]);
    } catch {
      port2.close();
      done(false);
    }
  });
}

// A missing reply can mean a suspended tab or a pre-updater client.
// In that case preserve the browser's normal last-window-close behavior.
export async function clientsReady(list: () => Promise<readonly UpdateClient[]>, timeout = 2000) {
  const clients = await list();
  if (!clients.length || !(await Promise.all(clients.map(c => ask(c, timeout)))).every(Boolean)) return false;
  const ready = new Set(clients.map(client => client.id));
  return (await list()).every(client => ready.has(client.id));
}
