import { afterEach, describe, expect, it, vi } from "vitest";

import type { JobLabel, TimelapseJob } from "../../src/timelapse/job";
import { type OpenedJob, openJob, readTimepoint } from "../../src/timelapse/read";
import { type FrameSink, type JobProgress, type RunJobOptions, runJob } from "../../src/timelapse/run-job";
import { MAX_REQUESTS, type RangeReadable } from "../../src/timelapse/stores";
import { MemoryZarr, type MemoryZarrOptions } from "./memory-zarr";

// Partial chunks on both edges. Every pixel of a chunk holds 10 times its t, plus its c.
const SHAPE = [8, 2, 1, 40, 48];
const CHUNKS = [1, 1, 1, 32, 32];

function memoryZarr(options: Partial<MemoryZarrOptions> = {}): MemoryZarr {
  return new MemoryZarr({ shape: SHAPE, chunks: CHUNKS, fill: ([t, c]) => 10 * t + c, ...options });
}

/** Two channels, red showing the first's values and green the second's. The area is in one chunk. */
function makeJob(timepoints: number[], overrides: Partial<TimelapseJob> = {}): TimelapseJob {
  return {
    version: 1,
    levelUrl: "https://example.com/image.zarr/0",
    axisLabels: ["t", "c", "z", "y", "x"],
    frames: timepoints.map((t) => ({ t })),
    box: { x: 2, y: 2, width: 4, height: 2 },
    scale: 1,
    width: 4,
    height: 2,
    channels: [
      { selection: [0, 0, 0, 0, 0], color: [255, 0, 0], contrastLimits: [0, 255] },
      { selection: [0, 1, 0, 0, 0], color: [0, 255, 0], contrastLimits: [0, 255] },
    ],
    opacity: 1,
    labels: [],
    fps: 5,
    bitrate: 1000,
    fileName: "image.mp4",
    ...overrides,
  };
}

/** Keeps each frame's first pixel, and whether it was finished or canceled. */
class FakeSink implements FrameSink {
  readonly frames: Array<{ index: number; red: number; green: number }> = [];
  finished = false;
  canceled = false;

  async add(rgba: Uint8ClampedArray, index: number): Promise<void> {
    this.frames.push({ index, red: rgba[0], green: rgba[1] });
  }
  async finish(): Promise<Uint8Array> {
    this.finished = true;
    return Uint8Array.of(1, 2, 3);
  }
  cancel(): void {
    this.canceled = true;
  }
}

function start(job: TimelapseJob, store: RangeReadable, options: Partial<RunJobOptions> = {}) {
  const sink = new FakeSink();
  const result = runJob(job, { open: () => store, sink, signal: new AbortController().signal, ...options });

  return { sink, result };
}

/** The opened image of a job without labels. */
function opened(store: RangeReadable): Promise<OpenedJob> {
  return openJob(makeJob([]), () => store);
}

function chunkKeys(store: MemoryZarr): string[] {
  return store.requests.map(({ key }) => key).filter((key) => key !== "/.zarray");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("readTimepoint", () => {
  const signal = new AbortController().signal;

  it("reads only the chunks under the area, for the job's channels", async () => {
    const store = memoryZarr();
    const pixels = await readTimepoint(await opened(store), makeJob([]), 3, signal);

    expect(chunkKeys(store)).toEqual(["/3.0.0.0.0", "/3.1.0.0.0"]);
    expect(pixels.channels.map((data) => [...Array.from(data)])).toEqual([Array(8).fill(30), Array(8).fill(31)]);
  });

  it("puts an area over a corner of four chunks together", async () => {
    const store = memoryZarr({ fill: ([, , , y, x]) => 1 + 2 * y + x });
    const job = makeJob([], { box: { x: 31, y: 31, width: 2, height: 2 } });

    const { channels } = await readTimepoint(await opened(store), job, 0, signal);

    expect([...Array.from(channels[0])]).toEqual([1, 2, 3, 4]);
  });

  it("rejects when a piece is missing, rather than filling it with zeros", async () => {
    const image = await opened(memoryZarr({ missing: [[3, 1, 0, 0, 0]] }));

    await expect(readTimepoint(image, makeJob([]), 3, signal)).rejects.toThrow("no piece at /3.1.0.0.0");
  });

  it("goes on reading others while failed pieces wait to be tried again", async () => {
    vi.useFakeTimers();
    // Enough timepoints, of two pieces each, to fill every place if a waiting piece kept its own.
    const failing = Array.from({ length: MAX_REQUESTS / 2 }, (_, t) => t);
    const store = memoryZarr({ failing: failing.flatMap((t) => [0, 1].map((c) => [t, c, 0, 0, 0])), failures: 1 });
    const image = await opened(store);
    const waiting = failing.map((t) => readTimepoint(image, makeJob([]), t, signal));
    const other = readTimepoint(image, makeJob([]), 7, signal);

    await vi.advanceTimersByTimeAsync(0);
    expect(chunkKeys(store)).toContain("/7.0.0.0.0");
    await vi.runAllTimersAsync();
    expect((await other).channels[0][0]).toBe(70);
    expect((await Promise.all(waiting)).map(({ channels }) => channels[0][0])).toEqual(failing.map((t) => 10 * t));
  });
});

describe("runJob", () => {
  it("hands over every timepoint in order, in color, and says how far it is", async () => {
    const progress: JobProgress[] = [];
    const { sink, result } = start(makeJob([1, 2, 5]), memoryZarr(), { onProgress: (next) => progress.push(next) });

    expect(await result).toEqual({ bytes: Uint8Array.of(1, 2, 3), skipped: [] });
    expect(sink.frames).toEqual([
      { index: 0, red: 10, green: 11 },
      { index: 1, red: 20, green: 21 },
      { index: 2, red: 50, green: 51 },
    ]);
    expect(progress).toEqual([1, 2, 3].map((done) => ({ done, total: 3 })));
  });

  it("skips a timepoint that misses one channel, and closes the gap", async () => {
    const { sink, result } = start(makeJob([0, 1, 2, 3]), memoryZarr({ missing: [[1, 1, 0, 0, 0]] }));

    expect((await result).skipped).toEqual([1]);
    expect(sink.frames.map(({ index, red }) => [index, red])).toEqual([
      [0, 0],
      [1, 20],
      [2, 30],
    ]);
  });

  it("ignores a missing piece outside the area", async () => {
    const { result } = start(makeJob([0, 1]), memoryZarr({ missing: [[1, 0, 0, 1, 1]] }));

    expect((await result).skipped).toEqual([]);
  });

  it("stops as soon as too many timepoints are missing, with no file", async () => {
    const missing = [0, 1, 2].map((t) => [t, 0, 0, 0, 0]);
    const store = memoryZarr({ missing });
    const { sink, result } = start(makeJob([0, 1, 2, 3, 4, 5, 6, 7]), store);

    await expect(result).rejects.toMatchObject({ refusal: "too-many-missing" });
    expect(sink).toMatchObject({ finished: false, canceled: true });
    expect(chunkKeys(store).some((key) => key.startsWith("/7."))).toBe(false);
  });

  it("asks again for a piece that fails, and still makes the whole video", async () => {
    vi.useFakeTimers();
    const store = memoryZarr({ failing: [[2, 0, 0, 0, 0]], failures: 2 });
    const { sink, result } = start(makeJob([0, 1, 2, 3]), store);

    await vi.runAllTimersAsync();
    expect((await result).skipped).toEqual([]);
    expect(sink.frames.map(({ index, red }) => [index, red])).toEqual([
      [0, 0],
      [1, 10],
      [2, 20],
      [3, 30],
    ]);
  });

  it("stops on a failure that lasts, rather than skipping the timepoint", async () => {
    vi.useFakeTimers();
    const store = memoryZarr({ failing: [[2, 0, 0, 0, 0]] });
    const { sink, result } = start(makeJob([0, 1, 2, 3, 4]), store);
    const refused = expect(result).rejects.toThrow("403");

    await vi.runAllTimersAsync();
    await refused;
    expect(sink).toMatchObject({ finished: false, canceled: true });
    expect(chunkKeys(store).filter((key) => key === "/2.0.0.0.0")).toHaveLength(3);
  });

  it("does not ask again for a missing piece", async () => {
    const store = memoryZarr({ missing: [[1, 0, 0, 0, 0]] });
    await start(makeJob([0, 1, 2, 3]), store).result;

    expect(chunkKeys(store).filter((key) => key === "/1.0.0.0.0")).toHaveLength(1);
  });

  it("stops at once when canceled while it waits to open the image again", async () => {
    vi.useFakeTimers();
    const get = vi.fn(() => Promise.reject(new Error("Failed to fetch")));
    const controller = new AbortController();
    const { sink, result } = start(makeJob([0, 1]), { get, getRange: get }, { signal: controller.signal });
    const stopped = expect(result).rejects.toThrow(/abort/i);

    await vi.advanceTimersByTimeAsync(1000);
    const sent = get.mock.calls.length;
    expect(sent).toBeGreaterThan(0);
    controller.abort();
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    expect(get).toHaveBeenCalledTimes(sent);
    expect(sink.canceled).toBe(true);
  });

  it("stops when canceled, sending no more requests", async () => {
    const controller = new AbortController();
    const store = memoryZarr({ delay: 5 });
    const { sink, result } = start(makeJob([0, 1, 2, 3, 4, 5, 6, 7]), store, {
      signal: controller.signal,
      onProgress: ({ done }) => done === 2 && controller.abort(),
    });

    await expect(result).rejects.toThrow(/abort/i);
    expect(sink).toMatchObject({ finished: false, canceled: true });
    const sent = store.requests.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.requests.length).toBe(sent);
    expect(sent).toBeLessThan(1 + 8 * 2);
  });

  it("reads two timepoints at once, within the limit on requests", async () => {
    const small = memoryZarr({ delay: 5 });
    await start(makeJob([0, 1, 2, 3]), small).result;
    expect(small.peakInFlight).toBe(2 * 2);

    // Four chunks for each of two channels, so two timepoints would be 16 requests.
    const large = memoryZarr({ delay: 5 });
    await start(makeJob([0, 1, 2, 3], { box: { x: 30, y: 30, width: 4, height: 2 } }), large).result;
    expect(large.peakInFlight).toBe(MAX_REQUESTS);
  });
});

describe("runJob, with labels", () => {
  const LABEL_URL = "https://example.com/image.zarr/labels/cells/0";
  const OTHER_URL = "https://example.com/image.zarr/labels/nuclei/0";

  /** A label over the whole area. Its value V is drawn in red as 100 + V, with no green. */
  function makeLabel(overrides: Partial<JobLabel> = {}): JobLabel {
    return {
      levelUrl: LABEL_URL,
      axisLabels: ["t", "y", "x"],
      selection: [0, 0, 0],
      box: { x: 2, y: 2, width: 4, height: 2 },
      toArea: [1, 0, 0, 1, 0, 0],
      opacity: 1,
      colors: Array.from({ length: 20 }, (_, value) => ({
        labelValue: value,
        rgba: [100 + value, 0, 0, 255] as const,
      })),
      ...overrides,
    };
  }

  /** A label's store, where every pixel at T holds T + 1. */
  function labelZarr(options: Partial<MemoryZarrOptions> = {}): MemoryZarr {
    return new MemoryZarr({ shape: [8, 40, 48], chunks: [1, 32, 32], fill: ([t]) => t + 1, ...options });
  }

  /** Runs a job with labels, each address having its own store. */
  function startWith(
    timepoints: number[],
    labels: JobLabel[],
    stores: Record<string, MemoryZarr>,
    image = memoryZarr(),
  ): ReturnType<typeof start> {
    return start(makeJob(timepoints, { labels }), image, { open: (url) => stores[url] ?? image });
  }

  function reds(sink: FakeSink): number[] {
    return sink.frames.map(({ red }) => red);
  }

  it("draws each timepoint's label over its image", async () => {
    const { sink, result } = startWith([1, 2, 5], [makeLabel()], { [LABEL_URL]: labelZarr() });
    await result;

    expect(sink.frames).toEqual([
      { index: 0, red: 102, green: 0 },
      { index: 1, red: 103, green: 0 },
      { index: 2, red: 106, green: 0 },
    ]);
  });

  it("draws the labels in the job's order", async () => {
    const labels = [makeLabel(), makeLabel({ levelUrl: OTHER_URL, opacity: 0.5 })];
    const stores = { [LABEL_URL]: labelZarr(), [OTHER_URL]: labelZarr({ fill: () => 11 }) };
    const { sink, result } = startWith([0, 2], labels, stores);
    await result;

    // Half of 111 over 101, and over 103.
    expect(reds(sink)).toEqual([106, 107]);
  });

  it("keeps a timepoint whose label is missing, and draws none there", async () => {
    const label = labelZarr({ missing: [[1, 0, 0]] });
    const { sink, result } = startWith([0, 1, 2, 3], [makeLabel()], { [LABEL_URL]: label });

    expect((await result).skipped).toEqual([]);
    expect(reds(sink)).toEqual([101, 10, 103, 104]);
  });

  it("skips a timepoint with no image, whatever its label", async () => {
    const image = memoryZarr({ missing: [[1, 0, 0, 0, 0]] });
    const { sink, result } = startWith([0, 1, 2, 3], [makeLabel()], { [LABEL_URL]: labelZarr() }, image);

    expect((await result).skipped).toEqual([1]);
    expect(reds(sink)).toEqual([101, 103, 104]);
  });

  it.each([
    ["one timepoint", ["t", "y", "x"], { shape: [1, 40, 48], chunks: [1, 32, 32] }],
    ["no t axis", ["y", "x"], { shape: [40, 48], chunks: [32, 32] }],
  ])("reads a label with %s once, even when the first timepoint has no image", async (_, axisLabels, size) => {
    // Slower than the image, so that it is still being read when the first timepoint fails.
    const store = labelZarr({ ...size, fill: () => 7, delay: 5 });
    const image = memoryZarr({ missing: [[0, 0, 0, 0, 0]] });
    const label = makeLabel({ axisLabels, selection: axisLabels.map(() => 0) });
    const { sink, result } = startWith([0, 1, 2, 3], [label], { [LABEL_URL]: store }, image);
    await result;

    expect(reds(sink)).toEqual([107, 107, 107]);
    expect(chunkKeys(store)).toHaveLength(1);
  });

  it("draws no label past the label's last timepoint", async () => {
    const store = labelZarr({ shape: [2, 40, 48] });
    const { sink, result } = startWith([0, 1, 2, 3], [makeLabel()], { [LABEL_URL]: store });
    await result;

    expect(reds(sink)).toEqual([101, 102, 20, 30]);
  });

  it("draws no label past the label's last plane", async () => {
    const store = labelZarr({ shape: [8, 3, 40, 48], chunks: [1, 1, 32, 32] });
    const label = makeLabel({ axisLabels: ["t", "z", "y", "x"], selection: [0, 5, 0, 0] });
    const { sink, result } = startWith([0, 1, 2, 3], [label], { [LABEL_URL]: store });
    await result;

    expect(reds(sink)).toEqual([0, 10, 20, 30]);
    expect(chunkKeys(store)).toEqual([]);
  });

  it("stops when a label keeps failing, as it does for the image", async () => {
    vi.useFakeTimers();
    const store = labelZarr({ failing: [[2, 0, 0]] });
    const { sink, result } = startWith([0, 1, 2, 3], [makeLabel()], { [LABEL_URL]: store });
    const refused = expect(result).rejects.toThrow("403");

    await vi.runAllTimersAsync();
    await refused;
    expect(sink).toMatchObject({ finished: false, canceled: true });
    expect(chunkKeys(store).filter((key) => key === "/2.0.0")).toHaveLength(3);
  });

  it("keeps the limit on requests over the image and all labels", async () => {
    let running = 0;
    let peak = 0;
    const counted = (store: RangeReadable): RangeReadable => {
      const count = async <T>(request: Promise<T>): Promise<T> => {
        running += 1;
        peak = Math.max(peak, running);
        return request.finally(() => {
          running -= 1;
        });
      };

      return {
        get: (key, options) => count(store.get(key, options)),
        getRange: (key, range, options) => count(store.getRange(key, range, options)),
      };
    };
    // Four pieces each, for two channels and two labels, so 16 for a timepoint.
    const box = { x: 30, y: 30, width: 4, height: 2 };
    const labels = [makeLabel({ box }), makeLabel({ box, levelUrl: OTHER_URL })];
    const stores: Record<string, RangeReadable> = {
      [LABEL_URL]: counted(labelZarr({ delay: 5 })),
      [OTHER_URL]: counted(labelZarr({ delay: 5 })),
    };
    const image = counted(memoryZarr({ delay: 5 }));
    await start(makeJob([0, 1, 2, 3], { box, labels }), image, { open: (url) => stores[url] ?? image }).result;

    expect(peak).toBe(MAX_REQUESTS);
  });
});
