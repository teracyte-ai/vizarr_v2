/**
 * The envelope of the host bridge. A request / response and event protocol between the app and the
 * page that embeds it, over a private MessageChannel. Described in docs/host-bridge.md, which is
 * the canonical copy. A host mirrors these types.
 */

export const BRIDGE_PROTOCOL = "vizarr-bridge";
export const BRIDGE_VERSION = 1;

export const DEFAULT_REQUEST_TIMEOUT_MS = 5000;

export type BridgeMethod = "GET" | "POST";
export type BridgeStatus = 200 | 204 | 400 | 404 | 405 | 409 | 422 | 500 | 503 | 504;
export type BridgeErrorCode =
  | "invalid_body"
  | "unknown_path"
  | "method_not_allowed"
  | "superseded"
  | "source_load_failed"
  | "internal"
  | "not_connected"
  | "timeout";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface Handshake {
  protocol: typeof BRIDGE_PROTOCOL;
  kind: "ready" | "connect";
  version: number;
}

export interface BridgeRequest {
  kind: "request";
  id: string;
  method: BridgeMethod;
  path: string;
  body?: Json;
}

export interface BridgeResponse {
  kind: "response";
  id: string;
  status: number;
  body?: Json;
}

export interface BridgeEvent {
  kind: "event";
  path: string;
  body: Json;
}

/** What an endpoint handler returns. The bridge adds the request's id. */
export interface BridgeResult {
  status: BridgeStatus;
  body?: Json;
}

export type BridgeHandler = (body: Json | undefined) => BridgeResult | Promise<BridgeResult>;

export function errorResult(status: BridgeStatus, code: BridgeErrorCode, message: string): BridgeResult {
  return { status, body: { error: { code, message } } };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
