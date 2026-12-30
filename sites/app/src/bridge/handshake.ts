import { BRIDGE_PROTOCOL, BRIDGE_VERSION, type Handshake, isRecord } from "./protocol";

/** As much of `window` as the handshake uses. */
export interface BridgeWindow {
  parent: unknown;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** A comma separated list of origins, as `VITE_BRIDGE_ALLOWED_ORIGINS` holds it. */
export function parseOrigins(list: string | undefined): string[] {
  return (list ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter((origin) => origin !== "");
}

function isConnect(data: unknown): boolean {
  return (
    isRecord(data) && data.protocol === BRIDGE_PROTOCOL && data.kind === "connect" && data.version === BRIDGE_VERSION
  );
}

/**
 * Tells the embedding page that the app is ready, and passes on the port of each `connect` it
 * answers with. Does nothing at all for a page that is not embedded. With no allowed origins,
 * any parent is accepted. Returns a function that stops listening.
 */
export function listenForHost(
  win: BridgeWindow,
  options: { allowedOrigins: readonly string[]; onConnect: (port: MessagePort) => void },
): () => void {
  if (win.parent === win) {
    return () => {};
  }
  const receive = (event: MessageEvent): void => {
    const { allowedOrigins, onConnect } = options;
    if (event.source !== win.parent || !isConnect(event.data) || !event.ports[0]) {
      return;
    }
    if (allowedOrigins.length > 0 && !allowedOrigins.includes(event.origin)) {
      return;
    }
    onConnect(event.ports[0]);
  };
  // Listening before saying so. The host answers at once.
  win.addEventListener("message", receive);
  const ready: Handshake = { protocol: BRIDGE_PROTOCOL, kind: "ready", version: BRIDGE_VERSION };
  // The message carries nothing, so it does not matter who reads it.
  (win.parent as { postMessage: (message: unknown, targetOrigin: string) => void }).postMessage(ready, "*");
  return () => win.removeEventListener("message", receive);
}
