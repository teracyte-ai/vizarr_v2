import type { LoadInfo } from "@biongff/vizarr";
import { createHostBridge } from "../../src/bridge/hostBridge";
import type { BridgeHost } from "../../src/bridge/session";

export const urlOf = (name: string): string => `https://example.com/${name}.zarr`;

/** The app and viewer as a session sees them, changed by hand. */
export function fakeApp(initial = "first") {
  const state = {
    sources: [urlOf(initial)],
    load: { source: urlOf(initial), status: "loaded" } as LoadInfo,
    tInfo: { tValue: 0, tMax: 4 } as { tValue: number; tMax: number } | null,
    /** False until the viewer has reported for the first time. */
    reporting: true,
    /** Set to keep the report stale after a request, as it is until React renders again. */
    lagging: false,
    calls: [] as unknown[][],
  };
  const host: BridgeHost = {
    viewer: () =>
      state.reporting
        ? {
            load: state.load,
            tInfo: state.tInfo,
            prepareImage: (url, request) => {
              state.calls.push(["prepare", url, request]);
              if (!state.lagging) {
                state.load = { source: url, status: "loading" };
              }
            },
          }
        : null,
    sources: () => state.sources,
    show: (url) => {
      state.calls.push(["show", url]);
      state.sources = [url];
    },
  };
  return { state, host };
}

/** A host's end of a channel, recording the events it is sent. */
export function fakeHost(port: MessagePort) {
  const client = createHostBridge(port);
  const events: [string, unknown][] = [];
  const examples: unknown[] = [];
  client.onEvent("/source", (body) => events.push(["/source", body]));
  client.onEvent("/time", (body) => events.push(["/time", body]));
  client.serve("POST", "/example-data", (body) => {
    examples.push(body);
    return { status: 200, body: { received: "ok" } };
  });
  return { client, events, examples };
}
