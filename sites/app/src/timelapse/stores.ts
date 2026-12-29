import * as zarr from "zarrita";

/** Requests a time-lapse keeps running at once, so that it leaves the viewer room on the network. */
export const MAX_REQUESTS = 6;

/** A store that can read part of a file, as asking whether a piece exists needs. */
export interface RangeReadable {
  get(key: zarr.AbsolutePath, options?: RequestInit): Promise<Uint8Array | undefined>;
  getRange(key: zarr.AbsolutePath, range: zarr.RangeQuery, options?: RequestInit): Promise<Uint8Array | undefined>;
}

/** An array read through one of this folder's stores. */
export type StoredArray = zarr.Array<zarr.DataType, zarr.AsyncReadable<RequestInit>>;

/**
 * Opens the array a store holds. `attrs: false` skips .zattrs, as the viewer does when it opens the
 * same arrays. zarrita accepts it but leaves it out of its types.
 */
export function openArray(store: zarr.AsyncReadable<RequestInit>): Promise<StoredArray> {
  return zarr.open(store, { kind: "array", attrs: false } as { kind: "array" });
}

/**
 * The store, running no more than `maxInFlight` of its requests at once. The rest wait their
 * turn, FCFS, and one whose signal aborts while it waits is never sent.
 */
export function limitRequests(store: RangeReadable, maxInFlight: number): RangeReadable {
  let running = 0;
  const waiting: Array<() => void> = [];

  const acquire = async (signal: AbortSignal | null | undefined): Promise<void> => {
    signal?.throwIfAborted();
    if (running < maxInFlight) {
      running += 1;
      return;
    }
    await new Promise<void>((res, rej) => {
      const start = (): void => {
        signal?.removeEventListener("abort", leave);
        res();
      };
      const leave = (): void => {
        waiting.splice(waiting.indexOf(start), 1);
        rej(signal?.reason);
      };
      waiting.push(start);
      signal?.addEventListener("abort", leave, { once: true });
    });
  };

  // A finished request hands its place straight to the first one waiting, so that a new
  // request cannot slip in between and make one too many.
  const release = (): void => {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      running -= 1;
    }
  };

  const run = async <T>(signal: AbortSignal | null | undefined, request: () => Promise<T>): Promise<T> => {
    await acquire(signal);
    try {
      return await request();
    } finally {
      release();
    }
  };

  return {
    get: (key, options) => run(options?.signal, () => store.get(key, options)),
    getRange: (key, range, options) => run(options?.signal, () => store.getRange(key, range, options)),
  };
}
