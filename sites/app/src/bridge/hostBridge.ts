import type { BridgePath } from "./api";
import {
  type BridgeErrorCode,
  type BridgeHandler,
  type BridgeMethod,
  type BridgeRequest,
  type BridgeResult,
  type BridgeStatus,
  DEFAULT_REQUEST_TIMEOUT_MS,
  type Json,
  errorResult,
  isRecord,
} from "./protocol";

/** What `request` resolves to. `data` on a 2xx status, `error` and `errorCode` otherwise. */
export interface BridgeReply {
  status: number;
  data: unknown;
  error: string | null;
  errorCode: string | null;
}

export interface HostBridge {
  request(method: BridgeMethod, path: BridgePath, body?: Json, timeoutMs?: number): Promise<BridgeReply>;
  onEvent(path: BridgePath, listener: (body: Json) => void): void;
  serve(method: BridgeMethod, path: BridgePath, handler: BridgeHandler): void;
  emit(path: BridgePath, body: Json): void;
  close(): void;
}

/** A failure found on this side, in the same shape as one the other side sends. */
function localReply(status: BridgeStatus, code: BridgeErrorCode, message: string): BridgeReply {
  return { status, data: null, error: message, errorCode: code };
}

function toReply(status: number, body: unknown): BridgeReply {
  if (status >= 200 && status < 300) {
    return { status, data: body ?? null, error: null, errorCode: null };
  }
  const error = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  return {
    status,
    data: null,
    error: typeof error?.message === "string" ? error.message : `Bridge error ${status}`,
    errorCode: typeof error?.code === "string" ? error.code : null,
  };
}

/**
 * One end of a MessagePort: the only code that posts or receives bridge messages. `request` never
 * rejects, and a closed bridge (503) or a request with no answer (504) come back as replies like
 * any other. Messages of an unknown kind, responses to an unknown id and events nobody listens
 * for are ignored. Ids come from a counter, as they only need to be unique on this port.
 */
export function createHostBridge(port: MessagePort): HostBridge {
  const pending = new Map<string, { resolve: (reply: BridgeReply) => void; timer: ReturnType<typeof setTimeout> }>();
  const listeners = new Map<string, Set<(body: Json) => void>>();
  const handlers = new Map<string, Map<string, BridgeHandler>>();
  let nextId = 0;
  let closed = false;

  async function answer(id: string, method: unknown, path: unknown, body: unknown): Promise<void> {
    const byMethod = typeof path === "string" ? handlers.get(path) : undefined;
    const handler = typeof method === "string" ? byMethod?.get(method) : undefined;
    let result: BridgeResult;
    if (!byMethod) {
      result = errorResult(404, "unknown_path", `No endpoint at ${String(path)}`);
    } else if (!handler) {
      result = errorResult(405, "method_not_allowed", `${String(method)} is not allowed on ${String(path)}`);
    } else {
      try {
        result = await handler(body as Json | undefined);
      } catch (error) {
        result = errorResult(500, "internal", error instanceof Error ? error.message : String(error));
      }
    }
    if (!closed) {
      port.postMessage({ kind: "response", id, status: result.status, body: result.body });
    }
  }

  function receive(event: MessageEvent): void {
    const message: unknown = event.data;
    if (!isRecord(message)) {
      return;
    }
    if (message.kind === "request" && typeof message.id === "string") {
      void answer(message.id, message.method, message.path, message.body);
    } else if (message.kind === "response" && typeof message.id === "string") {
      const entry = pending.get(message.id);
      if (entry) {
        clearTimeout(entry.timer);
        pending.delete(message.id);
        entry.resolve(toReply(typeof message.status === "number" ? message.status : 500, message.body));
      }
    } else if (message.kind === "event" && typeof message.path === "string") {
      for (const listener of listeners.get(message.path) ?? []) {
        listener(message.body as Json);
      }
    }
  }

  port.addEventListener("message", receive);
  port.start();

  return {
    request(method, path, body, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
      if (closed) {
        return Promise.resolve(localReply(503, "not_connected", "The bridge is closed"));
      }
      nextId += 1;
      const id = String(nextId);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve(localReply(504, "timeout", `${method} ${path} got no response in ${timeoutMs} ms`));
        }, timeoutMs);
        pending.set(id, { resolve, timer });
        const message: BridgeRequest = { kind: "request", id, method, path, body };
        port.postMessage(message);
      });
    },
    onEvent(path, listener) {
      const forPath = listeners.get(path) ?? new Set();
      listeners.set(path, forPath.add(listener));
    },
    serve(method, path, handler) {
      const byMethod = handlers.get(path) ?? new Map<string, BridgeHandler>();
      handlers.set(path, byMethod.set(method, handler));
    },
    emit(path, body) {
      if (!closed) {
        port.postMessage({ kind: "event", path, body });
      }
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      port.removeEventListener("message", receive);
      port.close();
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.resolve(localReply(503, "not_connected", "The bridge closed before a response arrived"));
      }
      pending.clear();
    },
  };
}
