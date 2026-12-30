import type { LoadInfo } from "@biongff/vizarr";
import type { SourceRequest } from "../api";
import { type BridgeResult, type Json, errorResult, isRecord } from "../protocol";
import type { BridgeHost } from "../session";

interface Pending {
  request: SourceRequest;
  resolve: (result: BridgeResult) => void;
  /** Whether the viewer and the app have been told. They are not until the viewer has reported. */
  started: boolean;
  /** The load reported when the request was passed on. Only a later report can answer it. */
  before: LoadInfo | null;
  /** Whether the app has had the url as its source, so that leaving it can be noticed. */
  shown: boolean;
}

function isMode(value: unknown): boolean {
  return value === undefined || value === "keep" || value === "reset";
}

function isIndex(value: unknown): boolean {
  return isMode(value) || Number.isInteger(value);
}

function parseSourceRequest(body: Json | undefined): SourceRequest | null {
  if (!isRecord(body)) {
    return null;
  }
  const { url, viewState, channels, t, z } = body;
  const valid =
    typeof url === "string" && url !== "" && isMode(viewState) && isMode(channels) && isIndex(t) && isIndex(z);
  return valid ? ({ url, viewState, channels, t, z } as SourceRequest) : null;
}

const superseded = (): BridgeResult => errorResult(409, "superseded", "Another image was asked for");

/**
 * POST /source. Swaps the image in place, and answers once the new one is loaded or has failed.
 * `update` is to be called whenever what the host reports may have changed.
 */
export function createSourceHandler(host: BridgeHost) {
  let pending: Pending | null = null;

  function settle(result: BridgeResult): void {
    pending?.resolve(result);
    pending = null;
  }

  function start(): void {
    const viewer = host.viewer();
    if (!pending || pending.started || !viewer) {
      return;
    }
    const { url, ...request } = pending.request;
    pending.started = true;
    pending.before = viewer.load;
    viewer.prepareImage(url, request);
    host.show(url);
  }

  function handle(body: Json | undefined): BridgeResult | Promise<BridgeResult> {
    const request = parseSourceRequest(body);
    if (!request) {
      return errorResult(400, "invalid_body", "Expected a url, and keep, reset or a whole number for t and z");
    }
    settle(superseded());
    return new Promise((resolve) => {
      pending = { request, resolve, started: false, before: null, shown: false };
      start();
    });
  }

  function update(): void {
    if (!pending) {
      return;
    }
    if (!pending.started) {
      start();
      return;
    }
    const { url } = pending.request;
    const load = host.viewer()?.load;
    if (load && load !== pending.before && load.source === url && load.status !== "loading") {
      settle(
        load.status === "loaded"
          ? { status: 200, body: { kept: load.kept ?? [], reset: load.reset ?? [] } }
          : errorResult(422, "source_load_failed", load.error ?? "The image could not be loaded"),
      );
      return;
    }
    const sources = host.sources();
    if (sources.length === 1 && sources[0] === url) {
      pending.shown = true;
    } else if (pending.shown) {
      settle(superseded());
    }
  }

  return { handle, update };
}
