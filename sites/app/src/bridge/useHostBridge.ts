import type { ViewerInfo } from "@biongff/vizarr";
import React from "react";
import { parseOrigins } from "./handshake";
import { type BridgeHost, startHostBridge } from "./session";

// Read at build time. Empty accepts any parent, as docs/host-bridge.md explains.
const ALLOWED_ORIGINS = parseOrigins(import.meta.env.VITE_BRIDGE_ALLOWED_ORIGINS);

/**
 * Lets the page that embeds the app drive it, as docs/host-bridge.md describes. Does nothing for
 * the app on its own. Returns the viewer's `onUserAxisChange`.
 */
export function useHostBridge(app: {
  viewerInfo: ViewerInfo | null;
  sources: readonly string[];
  show: BridgeHost["show"];
}): (axis: "t" | "z", value: number) => void {
  // The bridge outlives any one render, so it reads the app through a ref.
  const latest = React.useRef(app);
  React.useLayoutEffect(() => {
    latest.current = app;
  });

  const bridge = React.useRef<ReturnType<typeof startHostBridge> | null>(null);
  React.useEffect(() => {
    const host: BridgeHost = {
      viewer: () => latest.current.viewerInfo,
      sources: () => latest.current.sources,
      show: (url) => latest.current.show(url),
    };
    const started = startHostBridge(window, host, ALLOWED_ORIGINS);
    bridge.current = started;
    return () => {
      started.stop();
      bridge.current = null;
    };
  }, []);

  const { viewerInfo, sources } = app;
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the bridge reads has changed
  React.useEffect(() => bridge.current?.update(), [viewerInfo, sources]);

  return React.useCallback((axis, value) => bridge.current?.userAxisChange(axis, value), []);
}
