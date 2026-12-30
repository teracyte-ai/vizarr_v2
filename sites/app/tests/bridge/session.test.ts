import { afterEach, describe, expect, test, vi } from "vitest";
import { createBridgeSession } from "../../src/bridge/session";
import { fakeApp, fakeHost, urlOf } from "./fakes";

const closers: (() => void)[] = [];

afterEach(() => {
  for (const close of closers.splice(0)) {
    close();
  }
});

function connect(app = fakeApp()) {
  const channel = new MessageChannel();
  const host = fakeHost(channel.port2);
  const session = createBridgeSession(channel.port1, app.host);
  closers.push(session.close, host.client.close);

  /** Ask for an image, and wait until the app has been told of it. */
  async function ask(name: string, rest: object = {}) {
    const before = app.state.calls.length;
    const response = host.client.request("POST", "/source", { url: urlOf(name), ...rest });
    await vi.waitFor(() => expect(app.state.calls.length).toBeGreaterThan(before));
    return { response };
  }

  /** The viewer's report changes, as after a load. */
  function report(load: typeof app.state.load): void {
    app.state.load = load;
    session.update();
  }

  /** Give messages posted so far time to arrive. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  return { app, host, session, ask, report, settle };
}

describe("On connecting", () => {
  test("The host is sent what is on screen, and the example message", async () => {
    const { host } = connect();

    await vi.waitFor(() => expect(host.examples).toEqual([{ message: "hello from vizarr" }]));
    expect(host.events).toEqual([["/source", { url: urlOf("first"), status: "loaded" }]]);
  });

  test("Before the viewer has reported, the first source is sent as loading", async () => {
    const app = fakeApp();
    app.state.reporting = false;
    const { host } = connect(app);

    await vi.waitFor(() => expect(host.events).toEqual([["/source", { url: urlOf("first"), status: "loading" }]]));
  });
});

describe("/source events", () => {
  test("One is sent when the url or status changes, and only then", async () => {
    const { host, report, settle } = connect();

    report({ source: urlOf("next"), status: "loading" });
    report({ source: urlOf("next"), status: "loading" });
    report({ source: urlOf("next"), status: "error", error: "Not found" });
    await settle();

    expect(host.events.slice(1)).toEqual([
      ["/source", { url: urlOf("next"), status: "loading" }],
      ["/source", { url: urlOf("next"), status: "error", error: "Not found" }],
    ]);
  });
});

describe("POST /source", () => {
  test("Tells the viewer how to open the image, shows it, and answers once it is loaded", async () => {
    const { app, ask, report } = connect();

    const { response } = await ask("next", { viewState: "keep", channels: "keep", t: 2 });
    expect(app.state.calls).toEqual([
      ["prepare", urlOf("next"), { viewState: "keep", channels: "keep", t: 2 }],
      ["show", urlOf("next")],
    ]);
    report({ source: urlOf("next"), status: "loaded", kept: ["viewState", "channels"], reset: ["t", "z"] });

    expect(await response).toMatchObject({
      status: 200,
      data: { kept: ["viewState", "channels"], reset: ["t", "z"] },
    });
  });

  test("Answers 422 with the viewer's message when the load fails", async () => {
    const { ask, report } = connect();

    const { response } = await ask("broken");
    report({ source: urlOf("broken"), status: "error", error: "Not found" });

    expect(await response).toMatchObject({ status: 422, errorCode: "source_load_failed", error: "Not found" });
  });

  test("A newer request answers the older one 409", async () => {
    const { ask, report } = connect();

    const older = await ask("older");
    const newer = await ask("newer");
    report({ source: urlOf("newer"), status: "loaded", kept: [], reset: [] });

    expect(await older.response).toMatchObject({ status: 409, errorCode: "superseded" });
    expect(await newer.response).toMatchObject({ status: 200 });
  });

  test("Answers 409 when the app moves on to another image by itself", async () => {
    const { app, session, ask } = connect();

    const { response } = await ask("next");
    session.update();
    app.state.sources = [urlOf("drilled")];
    session.update();

    expect(await response).toMatchObject({ status: 409, errorCode: "superseded" });
  });

  test("Is not answered from a report made before the request", async () => {
    const app = fakeApp();
    app.state.load = { source: urlOf("retried"), status: "error", error: "Old failure" };
    app.state.lagging = true;
    const { ask, report, session } = connect(app);

    const { response } = await ask("retried");
    session.update();
    report({ source: urlOf("retried"), status: "loaded", kept: [], reset: [] });

    expect(await response).toMatchObject({ status: 200 });
  });

  test("Waits for the viewer when it has not reported yet", async () => {
    const app = fakeApp();
    app.state.reporting = false;
    const { host, session, report, settle } = connect(app);

    const response = host.client.request("POST", "/source", { url: urlOf("next") });
    await settle();
    expect(app.state.calls).toEqual([]);
    app.state.reporting = true;
    session.update();
    report({ source: urlOf("next"), status: "loaded", kept: [], reset: [] });

    expect(await response).toMatchObject({ status: 200 });
  });

  test.each([
    ["no body", undefined],
    ["no url", {}],
    ["an empty url", { url: "" }],
    ["an unknown mode", { url: urlOf("a"), viewState: "hold" }],
    ["a number for channels", { url: urlOf("a"), channels: 1 }],
    ["a fraction for t", { url: urlOf("a"), t: 1.5 }],
    ["a string for z", { url: urlOf("a"), z: "2" }],
  ])("Refuses %s with 400", async (_name, body) => {
    const { app, host } = connect();

    const response = await host.client.request("POST", "/source", body);

    expect(response).toMatchObject({ status: 400, errorCode: "invalid_body" });
    expect(app.state.calls).toEqual([]);
  });
});

describe("/time events", () => {
  test("Are sent for a timepoint the user picks, and not for one a request sets", async () => {
    const { host, session, ask, report, settle } = connect();

    const { response } = await ask("next", { t: 3 });
    report({ source: urlOf("next"), status: "loaded", kept: ["t"], reset: [] });
    await response;
    session.userAxisChange("z", 2);
    session.userAxisChange("t", 1.5);
    session.userAxisChange("t", 1);
    await settle();

    expect(host.events.filter(([path]) => path === "/time")).toEqual([["/time", { t: 1, tMax: 4 }]]);
  });
});

describe("POST /example-data", () => {
  test("Echoes the message, and refuses a body without one", async () => {
    const { host } = connect();

    expect(await host.client.request("POST", "/example-data", { message: "hi" })).toMatchObject({
      status: 200,
      data: { received: "hi" },
    });
    expect(await host.client.request("POST", "/example-data", { message: 1 })).toMatchObject({ status: 400 });
  });
});
