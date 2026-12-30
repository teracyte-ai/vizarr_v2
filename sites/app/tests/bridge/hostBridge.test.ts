import { afterEach, expect, test } from "vitest";
import { createHostBridge } from "../../src/bridge/hostBridge";

const opened: { close(): void }[] = [];

/** Two ends of one channel, each wrapped as a bridge. */
function pair() {
  const channel = new MessageChannel();
  const vizarr = createHostBridge(channel.port1);
  const host = createHostBridge(channel.port2);
  opened.push(vizarr, host);
  return { vizarr, host };
}

afterEach(() => {
  for (const bridge of opened.splice(0)) {
    bridge.close();
  }
});

test("A request is answered by the handler for its path and method", async () => {
  const { vizarr, host } = pair();
  vizarr.serve("POST", "/example-data", (body) => ({ status: 200, body: { received: body ?? null } }));

  const response = await host.request("POST", "/example-data", "hello");

  expect(response).toMatchObject({ status: 200, data: { received: "hello" }, errorCode: null });
});

test("An unknown path is a 404, a wrong method a 405, a handler that throws a 500", async () => {
  const { vizarr, host } = pair();
  vizarr.serve("POST", "/source", () => {
    throw new Error("broke");
  });

  expect(await host.request("POST", "/time")).toMatchObject({ status: 404, errorCode: "unknown_path" });
  expect(await host.request("GET", "/source")).toMatchObject({ status: 405, errorCode: "method_not_allowed" });
  expect(await host.request("POST", "/source")).toMatchObject({ status: 500, errorCode: "internal", error: "broke" });
});

test("An event reaches the listeners of its path", async () => {
  const { vizarr, host } = pair();
  const heard = new Promise((resolve) => host.onEvent("/time", resolve));

  vizarr.emit("/time", { t: 1, tMax: 4 });

  expect(await heard).toEqual({ t: 1, tMax: 4 });
});

test("A request with no answer times out, and one on a closed bridge is not sent", async () => {
  const { vizarr, host } = pair();
  vizarr.serve("POST", "/source", () => new Promise(() => {}));

  expect(await host.request("POST", "/source", undefined, 20)).toMatchObject({ status: 504, errorCode: "timeout" });
  host.close();
  expect(await host.request("POST", "/source")).toMatchObject({ status: 503, errorCode: "not_connected" });
});
