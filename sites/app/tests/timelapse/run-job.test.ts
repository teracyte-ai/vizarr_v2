import { describe, expect, it } from "vitest";

import type { TimelapseJob } from "../../src/timelapse/job";
import { openLevel, readTimepoint } from "../../src/timelapse/read";
import { type FrameSink, type JobProgress, type RunJobOptions, runJob } from "../../src/timelapse/run-job";
import { MAX_REQUESTS } from "../../src/timelapse/stores";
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

function start(job: TimelapseJob, store: MemoryZarr, options: Partial<RunJobOptions> = {}) {
  const sink = new FakeSink();
  const result = runJob(job, { store, sink, signal: new AbortController().signal, ...options });

  return { sink, result };
}

function chunkKeys(store: MemoryZarr): string[] {
  return store.requests.map(({ key }) => key).filter((key) => key !== "/.zarray");
}

describe("readTimepoint", () => {
  const signal = new AbortController().signal;

  it("reads only the chunks under the area, for the job's channels", async () => {
    const store = memoryZarr();
    const pixels = await readTimepoint(await openLevel(store), makeJob([]), 3, signal);

    expect(chunkKeys(store)).toEqual(["/3.0.0.0.0", "/3.1.0.0.0"]);
    expect(pixels.map((data) => [...Array.from(data)])).toEqual([Array(8).fill(30), Array(8).fill(31)]);
  });

  it("puts an area over a corner of four chunks together", async () => {
    const store = memoryZarr({ fill: ([, , , y, x]) => 1 + 2 * y + x });
    const job = makeJob([], { box: { x: 31, y: 31, width: 2, height: 2 } });

    expect([...Array.from((await readTimepoint(await openLevel(store), job, 0, signal))[0])]).toEqual([1, 2, 3, 4]);
  });

  it("rejects when a piece is missing, rather than filling it with zeros", async () => {
    const arr = await openLevel(memoryZarr({ missing: [[3, 1, 0, 0, 0]] }));

    await expect(readTimepoint(arr, makeJob([]), 3, signal)).rejects.toThrow("no piece at /3.1.0.0.0");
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

  it("stops on any other failure, rather than skipping the timepoint", async () => {
    const { sink, result } = start(makeJob([0, 1, 2, 3, 4]), memoryZarr({ failing: [[2, 0, 0, 0, 0]] }));

    await expect(result).rejects.toThrow("403");
    expect(sink).toMatchObject({ finished: false, canceled: true });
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
