import { describe, expect, it } from "vitest";

import { limitRequests } from "../../src/timelapse/stores";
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
