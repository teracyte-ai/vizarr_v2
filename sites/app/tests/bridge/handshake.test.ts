import { afterEach, describe, expect, test, vi } from "vitest";
import { listenForHost, parseOrigins } from "../../src/bridge/handshake";
import { startHostBridge } from "../../src/bridge/session";
import { fakeApp, fakeHost } from "./fakes";

const HOST = "https://host.example.com";
const connectMessage = { protocol: "vizarr-bridge", kind: "connect", version: 1 };

/** A window with a parent that records what it is posted, or standalone, its own parent. */
function fakeWindow(embedded = true) {
  const posted: unknown[][] = [];
  const listeners = new Set<(event: MessageEvent) => void>();
  const parent = { postMessage: (message: unknown, origin: string) => posted.push([message, origin]) };
  const win = {
    parent: parent as unknown,
    addEventListener: (_type: "message", listener: (event: MessageEvent) => void) => listeners.add(listener),
    removeEventListener: (_type: "message", listener: (event: MessageEvent) => void) => listeners.delete(listener),
  };
  if (!embedded) {
    win.parent = win;
  }
  function send(data: unknown, from: { source?: unknown; origin?: string; ports?: MessagePort[] } = {}): void {
    const { source = parent, origin = HOST, ports = [new MessageChannel().port1] } = from;
    for (const listener of listeners) {
      listener({ data, source, origin, ports } as unknown as MessageEvent);
    }
  }
  return { win, posted, listeners, send };
}

const closers: (() => void)[] = [];

afterEach(() => {
  for (const close of closers.splice(0)) {
    close();
  }
});

describe("The handshake", () => {
  test("A page on its own posts nothing and listens for nothing", () => {
    const { win, posted, listeners } = fakeWindow(false);

    listenForHost(win, { allowedOrigins: [], onConnect: () => {} });

    expect(posted).toEqual([]);
    expect(listeners.size).toBe(0);
  });

  test("An embedded page is listening by the time it says it is ready", () => {
    const { win, posted, listeners } = fakeWindow();
    let listeningWhenPosted = 0;
    win.parent = {
      postMessage: (message: unknown, origin: string) => {
        listeningWhenPosted = listeners.size;
        posted.push([message, origin]);
      },
    };

    const stop = listenForHost(win, { allowedOrigins: [], onConnect: () => {} });

    expect(posted).toEqual([[{ protocol: "vizarr-bridge", kind: "ready", version: 1 }, "*"]]);
    expect(listeningWhenPosted).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
  });

  test.each([
    ["another window", connectMessage, { source: {} }],
    ["another protocol", { ...connectMessage, protocol: "other" }, {}],
    ["another major version", { ...connectMessage, version: 2 }, {}],
    ["no port", connectMessage, { ports: [] }],
    ["an origin not allowed", connectMessage, { origin: "https://elsewhere.example.com" }],
  ])("Ignores a connect from %s", (_name, data, from) => {
    const { win, send } = fakeWindow();
    const onConnect = vi.fn();
    listenForHost(win, { allowedOrigins: [HOST], onConnect });

    send(data, from);

    expect(onConnect).not.toHaveBeenCalled();
  });

  test("Accepts a connect from the parent, on the allowed list or with no list", () => {
    const listed = fakeWindow();
    const open = fakeWindow();
    const onConnect = vi.fn();
    listenForHost(listed.win, { allowedOrigins: [HOST], onConnect });
    listenForHost(open.win, { allowedOrigins: [], onConnect });

    listed.send(connectMessage);
    open.send(connectMessage, { origin: "https://elsewhere.example.com" });

    expect(onConnect).toHaveBeenCalledTimes(2);
  });

  test("The allowed origins are a comma separated list, compared without a trailing slash", () => {
    expect(parseOrigins(undefined)).toEqual([]);
    expect(parseOrigins(" https://a.example.com/, ,https://b.example.com")).toEqual([
      "https://a.example.com",
      "https://b.example.com",
    ]);
  });
});

test("A second connect replaces the first port, which is closed", async () => {
  const { win, send } = fakeWindow();
  const app = fakeApp();
  const bridge = startHostBridge(win, app.host, []);
  const first = new MessageChannel();
  const second = new MessageChannel();
  const firstHost = fakeHost(first.port2);
  const secondHost = fakeHost(second.port2);
  closers.push(bridge.stop, firstHost.client.close, secondHost.client.close);

  send(connectMessage, { ports: [first.port1] });
  await vi.waitFor(() => expect(firstHost.events).toHaveLength(1));
  send(connectMessage, { ports: [second.port1] });
  await vi.waitFor(() => expect(secondHost.events).toHaveLength(1));
  bridge.userAxisChange("t", 2);

  await vi.waitFor(() => expect(secondHost.events).toHaveLength(2));
  expect(firstHost.events).toHaveLength(1);
  const late = await firstHost.client.request("POST", "/example-data", { message: "still there?" }, 50);
  expect(late.status).toBe(504);
});
