import * as zarr from "zarrita";

/** Requests a time-lapse keeps running at once, so that it leaves the viewer room on the network. */
export const MAX_REQUESTS = 6;

/** How long to wait before asking again after each failure, in milliseconds. One more failure is final. */
export const RETRY_PAUSES: ReadonlyArray<number> = [2000, 8000];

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
 * One limit for several stores. The stores it returns run no more than `maxInFlight` requests at
 * once, all of them together. The rest wait their turn, FCFS, and one whose signal aborts while it
 * waits is never sent.
 */
export function requestLimiter(maxInFlight: number): (store: RangeReadable) => RangeReadable {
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

  return (store) => ({
    get: (key, options) => run(options?.signal, () => store.get(key, options)),
    getRange: (key, range, options) => run(options?.signal, () => store.getRange(key, range, options)),
  });
}

/** One store with a limit of its own, as `requestLimiter` sets it. */
export function limitRequests(store: RangeReadable, maxInFlight: number): RangeReadable {
  return requestLimiter(maxInFlight)(store);
}

/** Why a read failed. The storage refused it, or no whole answer came. */
export type ReadFailure = "refused" | "unreachable";

/** Each reason, in words for the user, and what to do about it. */
export const READ_FAILURES: Record<ReadFailure, string> = {
  refused: "Access to this image has expired or was refused. Open the image again.",
  unreachable: "The image could not be reached. Check your connection.",
};

/** The start of what zarrita says of a refused request. It gives the status in no other way. */
const REFUSED = /^Unexpected response status 40[13]\b/;

/** Why a request failed, or null when its error does not tell. */
function failureOf(error: unknown): ReadFailure | null {
  // The browser's fetch gives a TypeError when no answer comes, or when it breaks off.
  if (error instanceof TypeError) {
    return "unreachable";
  }

  return error instanceof Error && REFUSED.test(error.message) ? "refused" : null;
}

/** Thrown when a read has failed for the last time. It says what the last error said. */
export class ReadError extends Error {
  /** Null when it is not known. */
  readonly failure: ReadFailure | null;

  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "ReadError";
    this.failure = failureOf(cause);
  }
}

/** Waits, unless the signal aborts first, which rejects at once with its reason. */
function pause(milliseconds: number, signal: AbortSignal | null | undefined): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/**
 * The store, asking again when a request fails, after each of `RETRY_PAUSES`. A file that is not
 * there is an answer, not a failure. The last failure is thrown as `ReadError`. The signal is for
 * requests that bring none of their own, as zarrita's do when it opens an array. Once a request's
 * signal has aborted, it is not sent again.
 */
export function retrying(store: RangeReadable, signal?: AbortSignal): RangeReadable {
  const run = async <T>(
    options: RequestInit | undefined,
    request: (options: RequestInit) => Promise<T>,
  ): Promise<T> => {
    const init: RequestInit = { signal, ...options };
    for (const milliseconds of RETRY_PAUSES) {
      try {
        return await request(init);
      } catch (error) {
        if (init.signal?.aborted) {
          throw error;
        }
        await pause(milliseconds, init.signal);
      }
    }

    try {
      return await request(init);
    } catch (error) {
      throw init.signal?.aborted ? error : new ReadError(error);
    }
  };

  return {
    get: (key, options) => run(options, (init) => store.get(key, init)),
    getRange: (key, range, options) => run(options, (init) => store.getRange(key, range, init)),
  };
}
