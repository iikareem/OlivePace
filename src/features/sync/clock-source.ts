let offset = 0;

export function adjustClock(serverMs: number, requestedAt: number) {
  const received = Date.now();
  if (Number.isFinite(serverMs) && received - requestedAt < 4000)
    offset = serverMs - (received + requestedAt) / 2;
}

export function currentTime() {
  return Math.round(Date.now() + offset);
}
