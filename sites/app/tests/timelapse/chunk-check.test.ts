import { afterEach, describe, expect, it, vi } from "vitest";

import { type MissingCheckRequest, chunkCoordsForBox, findMissingTimepoints } from "../../src/timelapse/chunk-check";
import { MAX_REQUESTS, RETRY_PAUSES } from "../../src/timelapse/stores";
import { MemoryZarr, type MemoryZarrOptions } from "./memory-zarr";

const AXES = ["t", "c", "z", "y", "x"];
const SHAPE = [5, 3, 1, 40, 48];
const CHUNKS = [1, 1, 1, 32, 32];
const WHOLE_IMAGE = { x: 0, y: 0, width: 48, height: 40 };
const ALL_CHANNELS = [
  [0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0],
  [0, 2, 0, 0, 0],
];
const EVERY_TIMEPOINT = [0, 1, 2, 3, 4];

function memoryZarr(options: Partial<MemoryZarrOptions> = {}): MemoryZarr {
  return new MemoryZarr({ shape: SHAPE, chunks: CHUNKS, ...options });
}

function check(store: MemoryZarr, request: Partial<MissingCheckRequest> = {}): Promise<Set<number>> {
  return findMissingTimepoints(store, {
    box: WHOLE_IMAGE,
    selections: ALL_CHANNELS,
    axisLabels: AXES,
    timepoints: EVERY_TIMEPOINT,
    ...request,
  });
}

/** Every chunk of every channel at one timepoint. */
function wholeTimepoint(t: number): number[][] {
  return [0, 1, 2].flatMap((c) => chunkCoordsForBox(WHOLE_IMAGE, [t, c, 0, 0, 0], SHAPE, CHUNKS, AXES));
}

/** The chunks that were read, leaving out the metadata. */
function chunkRequests(store: MemoryZarr): MemoryZarr["requests"] {
  return store.requests.filter(({ key }) => !key.startsWith("/.") && key !== "/zarr.json");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("chunkCoordsForBox", () => {
  it("finds the one chunk a small box sits in", () => {
    const box = { x: 2, y: 3, width: 10, height: 10 };

    expect(chunkCoordsForBox(box, [4, 1, 0, 0, 0], SHAPE, CHUNKS, AXES)).toEqual([[4, 1, 0, 0, 0]]);
  });

  it("finds the four chunks around a corner", () => {
    const box = { x: 30, y: 30, width: 4, height: 4 };

    expect(chunkCoordsForBox(box, [0, 0, 0, 0, 0], SHAPE, CHUNKS, AXES)).toEqual([
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1],
      [0, 0, 0, 1, 0],
      [0, 0, 0, 1, 1],
    ]);
  });

  it("counts the partial chunks at the image's edges", () => {
    expect(chunkCoordsForBox(WHOLE_IMAGE, [0, 0, 0, 0, 0], SHAPE, CHUNKS, AXES)).toEqual([
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1],
      [0, 0, 0, 1, 0],
      [0, 0, 0, 1, 1],
    ]);
  });

  it("leaves out the part of a box outside the image", () => {
    const box = { x: 40, y: -10, width: 100, height: 20 };

    expect(chunkCoordsForBox(box, [0, 0, 0, 0, 0], SHAPE, CHUNKS, AXES)).toEqual([[0, 0, 0, 0, 1]]);
  });

  it("finds no chunks for a box entirely outside the image", () => {
    const box = { x: 48, y: 0, width: 10, height: 10 };

    expect(chunkCoordsForBox(box, [0, 0, 0, 0, 0], SHAPE, CHUNKS, AXES)).toEqual([]);
  });

  it("refuses an index outside its axis", () => {
    expect(() => chunkCoordsForBox(WHOLE_IMAGE, [5, 0, 0, 0, 0], SHAPE, CHUNKS, AXES)).toThrow(RangeError);
  });
});

describe("findMissingTimepoints", () => {
  it("finds nothing when every chunk is there", async () => {
    expect(await check(memoryZarr())).toEqual(new Set());
  });

  it("finds a timepoint with no image at all", async () => {
    const store = memoryZarr({ missing: wholeTimepoint(3) });

    expect(await check(store)).toEqual(new Set([3]));
  });

  it("counts a timepoint missing when one channel is", async () => {
    const store = memoryZarr({ missing: [[2, 1, 0, 0, 0]] });

    expect(await check(store)).toEqual(new Set([2]));
  });

  it("ignores a hidden channel", async () => {
    const store = memoryZarr({ missing: [[1, 2, 0, 0, 0]] });

    expect(await check(store, { selections: ALL_CHANNELS.slice(0, 2) })).toEqual(new Set());
  });

  it("counts a timepoint missing when part of the box is", async () => {
    const store = memoryZarr({ missing: [[4, 0, 0, 1, 1]] });

    expect(await check(store)).toEqual(new Set([4]));
  });

  it("ignores a missing chunk outside the box", async () => {
    const store = memoryZarr({ missing: [[4, 0, 0, 1, 1]] });

    expect(await check(store, { box: { x: 0, y: 0, width: 16, height: 16 } })).toEqual(new Set());
  });

  it("checks only the timepoints asked for", async () => {
    const store = memoryZarr({ missing: wholeTimepoint(3) });

    expect(await check(store, { timepoints: [0, 2, 4] })).toEqual(new Set());
  });

  it("reads the metadata once, then one byte of each chunk and never a whole one", async () => {
    const store = memoryZarr();
    await check(store);
    const requests = chunkRequests(store);

    expect(store.requests.filter((request) => !requests.includes(request))).toEqual([{ key: "/.zarray" }]);
    expect(requests).toHaveLength(5 * 3 * 4);
    for (const { range } of requests) {
      expect(range).toEqual({ offset: 0, length: 1 });
    }
  });

  it("works when chunk keys are folders", async () => {
    const store = memoryZarr({ separator: "/", missing: [[3, 0, 0, 0, 0]] });

    expect(await check(store)).toEqual(new Set([3]));
    expect(chunkRequests(store)[0].key).toBe("/0/0/0/0/0");
  });

  it("asks again for a piece that fails, and goes by the answer", async () => {
    vi.useFakeTimers();
    const store = memoryZarr({ failing: [[1, 0, 0, 0, 0]], failures: 2, missing: wholeTimepoint(3) });
    const found = check(store);

    await vi.runAllTimersAsync();
    expect(await found).toEqual(new Set([3]));
  });

  it("fails when a read keeps being refused, rather than count it missing", async () => {
    vi.useFakeTimers();
    const store = memoryZarr({ failing: [[1, 0, 0, 0, 0]] });
    const refused = expect(check(store)).rejects.toThrow("Unexpected response status 403");

    await vi.runAllTimersAsync();
    await refused;
    expect(store.requests.filter(({ key }) => key === "/1.0.0.0.0")).toHaveLength(1 + RETRY_PAUSES.length);
  });

  it("gives up on an image it is refused without asking for every piece", async () => {
    vi.useFakeTimers();
    const shape = [200, 1, 1, 32, 32];
    const timepoints = Array.from({ length: 200 }, (_, t) => t);
    const store = memoryZarr({ shape, failing: timepoints.map((t) => [t, 0, 0, 0, 0]) });
    const refused = expect(check(store, { selections: [[0, 0, 0, 0, 0]], timepoints })).rejects.toThrow("403");

    await vi.runAllTimersAsync();
    await refused;
    expect(new Set(chunkRequests(store).map(({ key }) => key)).size).toBeLessThan(100);
  });

  it("asks once for a missing piece", async () => {
    const store = memoryZarr({ missing: [[3, 0, 0, 0, 0]] });
    await check(store);

    expect(store.requests.filter(({ key }) => key === "/3.0.0.0.0")).toHaveLength(1);
  });

  it("goes on checking others while failed pieces wait to be tried again", async () => {
    vi.useFakeTimers();
    // Every piece of the first timepoint, more than enough to fill every place if each kept its own.
    const store = memoryZarr({ failing: wholeTimepoint(0), failures: 1 });
    const found = check(store);

    await vi.advanceTimersByTimeAsync(0);
    expect(chunkRequests(store)).toHaveLength(5 * 3 * 4);
    await vi.runAllTimersAsync();
    expect(await found).toEqual(new Set());
  });

  it("stops at once when aborted while it waits to open the image again", async () => {
    vi.useFakeTimers();
    const get = vi.fn(() => Promise.reject(new Error("Failed to fetch")));
    const controller = new AbortController();
    const request = { box: WHOLE_IMAGE, selections: ALL_CHANNELS, axisLabels: AXES, timepoints: EVERY_TIMEPOINT };
    const found = findMissingTimepoints({ get, getRange: get }, { ...request, signal: controller.signal });
    const stopped = expect(found).rejects.toThrow(/abort/i);

    await vi.advanceTimersByTimeAsync(1000);
    const sent = get.mock.calls.length;
    expect(sent).toBeGreaterThan(0);
    controller.abort();
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    expect(get).toHaveBeenCalledTimes(sent);
  });

  it("keeps no more than the limit of requests running at once", async () => {
    const store = memoryZarr({ delay: 5 });
    await check(store);

    expect(store.peakInFlight).toBe(MAX_REQUESTS);
  });

  it("refuses to start when already aborted", async () => {
    const store = memoryZarr();
    const controller = new AbortController();
    controller.abort();

    await expect(check(store, { signal: controller.signal })).rejects.toThrow();
    expect(store.requests).toEqual([]);
  });

  it("reads no chunks once aborted", async () => {
    const store = memoryZarr();
    const controller = new AbortController();
    const pending = check(store, { signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toThrow();
    expect(chunkRequests(store)).toEqual([]);
  });

  it("refuses an image with no t axis", async () => {
    const store = memoryZarr();

    await expect(check(store, { axisLabels: ["c", "z", "y", "x", "w"] })).rejects.toThrow("no t axis");
  });
});
