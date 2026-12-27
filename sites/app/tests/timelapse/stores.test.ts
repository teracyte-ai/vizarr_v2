import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as zarr from "zarrita";

import { ReadError, limitRequests, requestLimiter, retrying } from "../../src/timelapse/stores";
import { MemoryZarr } from "./memory-zarr";

const FIRST_BYTE = { offset: 0, length: 1 };

/** Twelve one-byte files, at /0 to /11, each taking 10 ms to read. */
function slowStore(): MemoryZarr {
  return new MemoryZarr({ shape: [12], chunks: [1], delay: 10 });
}

function readAll(read: (key: `/${number}`) => Promise<Uint8Array | undefined>): Array<Promise<Uint8Array | undefined>> {
  return Array.from({ length: 12 }, (_, index) => read(`/${index}`));
}

describe("limitRequests", () => {
  it("runs no more than the limit at once, and runs them all", async () => {
    const store = slowStore();
    const limited = limitRequests(store, 3);
    const results = await Promise.all(readAll((key) => limited.getRange(key, FIRST_BYTE)));

    expect(store.peakInFlight).toBe(3);
    expect(store.requests).toHaveLength(12);
    expect(results.every((bytes) => bytes?.length === 1)).toBe(true);
  });

  it("starts waiting requests in the order they came", async () => {
    const store = slowStore();
    const limited = limitRequests(store, 1);
    await Promise.all(readAll((key) => limited.get(key)));

    expect(store.requests.map(({ key }) => key)).toEqual(Array.from({ length: 12 }, (_, index) => `/${index}`));
  });

  it("never sends the requests still waiting when aborted", async () => {
    const store = slowStore();
    const limited = limitRequests(store, 3);
    const controller = new AbortController();
    const pending = readAll((key) => limited.getRange(key, FIRST_BYTE, { signal: controller.signal }));
    controller.abort();
    const results = await Promise.allSettled(pending);

    expect(results.every(({ status }) => status === "rejected")).toBe(true);
    expect(store.requests).toHaveLength(3);
  });

  it("frees a place when a request fails", async () => {
    const store = new MemoryZarr({ shape: [2], chunks: [1], failing: [[0]] });
    const limited = limitRequests(store, 1);

    await expect(limited.get("/0")).rejects.toThrow("403");
    expect(await limited.get("/1")).toHaveLength(1);
  });
});

describe("requestLimiter", () => {
  it("counts the requests of all its stores together", async () => {
    let running = 0;
    let peak = 0;
    const answer = async (): Promise<Uint8Array> => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return Uint8Array.of(1);
    };
    const limited = requestLimiter(3);
    const stores = [1, 2].map(() => limited({ get: answer, getRange: answer }));
    await Promise.all(stores.flatMap((store) => readAll((key) => store.get(key))));

    expect(peak).toBe(3);
  });
});

describe("retrying", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A one-byte file at /0, which fails the given number of times before it answers. Always when left out. */
  function failingStore(failures?: number): MemoryZarr {
    return new MemoryZarr({ shape: [1], chunks: [1], failing: [[0]], failures });
  }

  it("asks again 2 seconds after a failure", async () => {
    const store = failingStore(1);
    const reading = retrying(store).get("/0");

    await vi.advanceTimersByTimeAsync(1999);
    expect(store.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.requests).toHaveLength(2);
    expect(await reading).toHaveLength(1);
  });

  it("asks a last time 8 seconds after a second failure", async () => {
    const store = failingStore(2);
    const reading = retrying(store).get("/0");

    await vi.advanceTimersByTimeAsync(2000 + 7999);
    expect(store.requests).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.requests).toHaveLength(3);
    expect(await reading).toHaveLength(1);
  });

  it("gives up with the store's error after three attempts", async () => {
    const store = failingStore();
    const refused = expect(retrying(store).get("/0")).rejects.toThrow("403");

    await vi.runAllTimersAsync();
    await refused;
    expect(store.requests).toHaveLength(3);
  });

  it("does not call it a failed read when the last attempt is aborted", async () => {
    let attempts = 0;
    const get = (_key: string, options?: RequestInit): Promise<Uint8Array | undefined> => {
      attempts += 1;

      return attempts < 3
        ? Promise.reject(new TypeError("Failed to fetch"))
        : new Promise((_, reject) => {
            options?.signal?.addEventListener("abort", () => reject(options.signal?.reason));
          });
    };
    const controller = new AbortController();
    const canceled = new Error("canceled");
    const stopped = expect(
      retrying({ get, getRange: (key, _, options) => get(key, options) }, controller.signal).get("/0"),
    ).rejects.toBe(canceled);

    await vi.advanceTimersByTimeAsync(2000 + 8000);
    expect(attempts).toBe(3);
    controller.abort(canceled);
    await stopped;
  });

  it("does not ask again for a file that is not there", async () => {
    const store = new MemoryZarr({ shape: [1], chunks: [1], missing: [[0]] });

    expect(await retrying(store).get("/0")).toBeUndefined();
    expect(store.requests).toHaveLength(1);
  });

  it("asks for the same range again", async () => {
    const store = failingStore(1);
    const reading = retrying(store).getRange("/0", FIRST_BYTE);

    await vi.runAllTimersAsync();
    expect(await reading).toHaveLength(1);
    expect(store.requests).toEqual(Array(2).fill({ key: "/0", range: FIRST_BYTE }));
  });

  it("stops waiting when the request's own signal aborts, even if the store has one too", async () => {
    const store = failingStore();
    const controller = new AbortController();
    const retried = retrying(store, new AbortController().signal);
    const stopped = expect(retried.get("/0", { signal: controller.signal })).rejects.toThrow("canceled");

    await vi.advanceTimersByTimeAsync(1000);
    controller.abort(new Error("canceled"));
    await stopped;
    // Nothing is left to wake up later.
    expect(vi.getTimerCount()).toBe(0);
    expect(store.requests).toHaveLength(1);
  });

  it("stops waiting when the store's signal aborts, for a request without one", async () => {
    const store = failingStore();
    const controller = new AbortController();
    const stopped = expect(retrying(store, controller.signal).get("/0")).rejects.toThrow("canceled");

    await vi.advanceTimersByTimeAsync(1000);
    controller.abort(new Error("canceled"));
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    expect(store.requests).toHaveLength(1);
  });

  it("does not ask again when the request itself is aborted", async () => {
    const store = new MemoryZarr({ shape: [1], chunks: [1], delay: 10 });
    const controller = new AbortController();
    const stopped = expect(retrying(store).get("/0", { signal: controller.signal })).rejects.toThrow("canceled");

    controller.abort(new Error("canceled"));
    await stopped;
    expect(vi.getTimerCount()).toBe(0);
    expect(store.requests).toHaveLength(1);
  });
});

describe("ReadError", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** What a read through zarrita's own store ends with, when every request gets this answer. */
  async function lastError(answer: () => Promise<Response>): Promise<unknown> {
    vi.stubGlobal("fetch", answer);
    const reading = retrying(new zarr.FetchStore("https://example.com/image.zarr"))
      .get("/0")
      .catch((error) => error);
    await vi.runAllTimersAsync();

    return reading;
  }

  it.each([401, 403])("says that a read answered with %i was refused", async (status) => {
    const error = await lastError(async () => new Response(null, { status }));

    expect(error).toBeInstanceOf(ReadError);
    expect(error).toMatchObject({ failure: "refused", message: expect.stringContaining(`${status}`) });
  });

  it("says that the image could not be reached when no answer comes", async () => {
    const cause = new TypeError("Failed to fetch");
    const error = await lastError(() => Promise.reject(cause));

    expect(error).toBeInstanceOf(ReadError);
    expect(error).toMatchObject({ failure: "unreachable", message: "Failed to fetch", cause });
  });

  it("says the same when the connection drops halfway through an answer", async () => {
    const body = (): ReadableStream =>
      new ReadableStream({ start: (controller) => controller.error(new TypeError("network error")) });
    const error = await lastError(async () => new Response(body()));

    expect(error).toMatchObject({ failure: "unreachable" });
  });

  it("gives no reason for any other failure, and passes on what it said", async () => {
    const error = await lastError(async () => new Response(null, { status: 500 }));

    expect(error).toBeInstanceOf(ReadError);
    expect(error).toMatchObject({ failure: null, message: expect.stringContaining("500") });
  });
});
