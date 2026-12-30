import type { ViewerInfo } from "@biongff/vizarr";
import type { SourceEvent, TimeEvent } from "./api";
import { sendExampleData, serveExampleData } from "./handlers/exampleData";
import { createSourceHandler } from "./handlers/source";
import { type BridgeWindow, listenForHost } from "./handshake";
import { createHostBridge } from "./hostBridge";

/** What the bridge reads from the app and viewer, and does to them. Read anew on every use. */
export interface BridgeHost {
  /** The viewer's latest report, or null before the first. */
  viewer(): Pick<ViewerInfo, "load" | "tInfo" | "prepareImage"> | null;
  sources(): readonly string[];
  /** Make `url` the source, without a history entry. */
  show(url: string): void;
}

/** One connection to a host. */
export function createBridgeSession(port: MessagePort, host: BridgeHost) {
  const bridge = createHostBridge(port);
  const source = createSourceHandler(host);
  let sent = "";

  function sendSource(): void {
    const load = host.viewer()?.load;
    const event: SourceEvent = load
      ? { url: load.source, status: load.status, ...(load.error ? { error: load.error } : {}) }
      : { url: host.sources()[0] ?? "", status: "loading" };
    const key = `${event.status} ${event.url}`;
    if (key !== sent) {
      sent = key;
      bridge.emit("/source", event);
    }
  }

  bridge.serve("POST", "/source", source.handle);
  serveExampleData(bridge);
  // Sent at once, loading or not. It is also how the host knows it is connected.
  sendSource();
  void sendExampleData(bridge);

  return {
    /** To be called whenever the app's or the viewer's state has changed. */
    update(): void {
      sendSource();
      source.update();
    },
    /** The user moved along an axis in the viewer. The host follows the timepoint only. */
    userAxisChange(axis: "t" | "z", value: number): void {
      // The viewer's number input takes fractions, which are no timepoint.
      if (axis !== "t" || !Number.isInteger(value)) {
        return;
      }
      const event: TimeEvent = { t: value, tMax: host.viewer()?.tInfo?.tMax ?? value };
      bridge.emit("/time", event);
    },
    close: bridge.close,
  };
}

/**
 * Connects the app to the page that embeds it, if one asks. A new connection replaces the one
 * before, as each load of the host page makes its own.
 */
export function startHostBridge(win: BridgeWindow, host: BridgeHost, allowedOrigins: readonly string[]) {
  let session: ReturnType<typeof createBridgeSession> | null = null;
  const stopListening = listenForHost(win, {
    allowedOrigins,
    onConnect: (port) => {
      session?.close();
      session = createBridgeSession(port, host);
    },
  });
  return {
    update: (): void => session?.update(),
    userAxisChange: (axis: "t" | "z", value: number): void => session?.userAxisChange(axis, value),
    stop: (): void => {
      stopListening();
      session?.close();
      session = null;
    },
  };
}
