import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAUNCH_TIMEOUT, RECEIVE_TIMEOUT, launchJob, receiveJob } from "../../src/timelapse/handoff";
import type { TimelapseJob } from "../../src/timelapse/job";

const ORIGIN = "https://app.example.com";

const JOB: TimelapseJob = {
  version: 1,
  levelUrl: "https://example.com/image.zarr/0?token=secret",
  axisLabels: ["t", "y", "x"],
  frames: [{ t: 0 }, { t: 1 }],
  box: { x: 0, y: 0, width: 4, height: 4 },
  scale: 1,
  width: 4,
  height: 4,
  channels: [{ selection: [0, 0, 0], color: [255, 255, 255], contrastLimits: [0, 255] }],
  opacity: 1,
  labels: [],
  fps: 5,
  bitrate: 100,
  fileName: "image_t0-1.mp4",
};

/** A window with only what the handoff uses. `postMessage` delivers when the target origin allows it. */
class FakeWindow {
  readonly location = { href: `${ORIGIN}/?source=https://example.com/image.zarr%3Ftoken%3Dsecret`, origin: ORIGIN };
  readonly listeners = new Set<(event: MessageEvent) => void>();
  opener: Pick<Window, "postMessage"> | null = null;
  openedUrl = "";
  tab: unknown = null;

  addEventListener = (_: string, listener: unknown): void => {
    this.listeners.add(listener as (event: MessageEvent) => void);
  };
  removeEventListener = (_: string, listener: unknown): void => {
    this.listeners.delete(listener as (event: MessageEvent) => void);
  };
  open = (url?: string | URL): Window | null => {
    this.openedUrl = String(url);
    return this.tab as Window | null;
  };
  deliver(data: unknown, source: unknown, origin = ORIGIN): void {
    for (const listener of [...this.listeners]) {
      listener({ data, source, origin } as MessageEvent);
    }
  }
}

/** A frame and the tab it opens, each seeing the other as the source of its messages. */
function connect(): { frame: FakeWindow; tab: FakeWindow } {
  const frame = new FakeWindow();
  const tab = new FakeWindow();
  const tabSeenByFrame = {
    postMessage: (data: unknown, target: string) => target === ORIGIN && tab.deliver(data, frameSeenByTab),
  };
  const frameSeenByTab = {
    postMessage: (data: unknown, target: string) => target === ORIGIN && frame.deliver(data, tabSeenByFrame),
  };
  frame.tab = tabSeenByFrame;
  tab.opener = frameSeenByTab as Pick<Window, "postMessage">;

  return { frame, tab };
}

const launch = (frame: FakeWindow) => launchJob(JOB, frame as unknown as Window);
const receive = (tab: FakeWindow) => receiveJob(tab as unknown as Window);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("handing over a job", () => {
  it("gives the tab its job, and tells the frame it arrived", async () => {
    const { frame, tab } = connect();
    const outcome = launch(frame);

    expect(await receive(tab)).toEqual(JOB);
    expect(await outcome).toBe("received");
  });

  it("does not confirm a job the tab cannot make", async () => {
    const { frame, tab } = connect();
    const outcome = launchJob({ ...JOB, version: 2 } as unknown as TimelapseJob, frame as unknown as Window);

    expect(await receive(tab)).toBeNull();
    await vi.advanceTimersByTimeAsync(LAUNCH_TIMEOUT);
    expect(await outcome).toBe("no-answer");
  });

  it("opens the tab at an address without the image's", () => {
    const { frame } = connect();
    launch(frame);

    expect(frame.openedUrl).toBe(`${ORIGIN}/?view=timelapse`);
  });

  it("does not answer a tab that is reloaded", async () => {
    const { frame, tab } = connect();
    launch(frame);
    await receive(tab);

    const again = receive(tab);
    await vi.advanceTimersByTimeAsync(RECEIVE_TIMEOUT);
    expect(await again).toBeNull();
    expect(frame.listeners.size).toBe(0);
  });

  it("says when the browser blocks the tab", async () => {
    expect(await launch(new FakeWindow())).toBe("blocked");
  });

  it("gives up on a tab that never asks", async () => {
    const outcome = launch(connect().frame);
    await vi.advanceTimersByTimeAsync(LAUNCH_TIMEOUT);

    expect(await outcome).toBe("no-answer");
  });

  it("has no job for a page opened by hand", async () => {
    expect(await receive(new FakeWindow())).toBeNull();
  });

  it("gives the job to no other window or site", () => {
    const { frame } = connect();
    const stranger = { postMessage: vi.fn() };
    const tab = frame.tab as { postMessage: unknown };
    tab.postMessage = vi.fn();
    launch(frame);
    frame.deliver({ type: "vizarr-timelapse-ready" }, stranger);
    frame.deliver({ type: "vizarr-timelapse-ready" }, tab, "https://elsewhere.example.com");

    expect(stranger.postMessage).not.toHaveBeenCalled();
    expect(tab.postMessage).not.toHaveBeenCalled();
  });

  it("takes a job from no other window or site", async () => {
    const tab = new FakeWindow();
    tab.opener = { postMessage: vi.fn() };
    const received = receive(tab);
    tab.deliver({ type: "vizarr-timelapse-job", job: JOB }, {});
    tab.deliver({ type: "vizarr-timelapse-job", job: JOB }, tab.opener, "https://elsewhere.example.com");
    await vi.advanceTimersByTimeAsync(RECEIVE_TIMEOUT);

    expect(await received).toBeNull();
  });
});
