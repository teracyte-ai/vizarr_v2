import type * as zarr from "zarrita";

import type { RangeReadable } from "../../src/timelapse/stores";

export interface MemoryZarrOptions {
  shape: number[];
  chunks: number[];
  /** How chunk keys join their indices: "0.1.2" or "0/1/2". */
  separator?: "." | "/";
  /** Chunks the array does not have, which answer like a 404. */
  missing?: number[][];
  /** Chunks whose reads fail, the way a refused request does. */
  failing?: number[][];
  /** How many times each of those fails before it answers. Always when left out. */
  failures?: number;
  /** The value every pixel of a chunk holds, given the chunk's indices. 0 when left out. */
  fill?: (coords: number[]) => number;
  /** How long each request takes, in milliseconds. */
  delay?: number;
}

export interface LoggedRequest {
  key: string;
  range?: zarr.RangeQuery;
}

/**
 * A zarr v2 array of bytes held in memory, each chunk of one value, which answers like a server would:
 * `undefined` for a chunk it does not have, and an error for one that fails. It logs every
 * request, and counts how many ran at once.
 */
export class MemoryZarr implements RangeReadable {
  readonly requests: LoggedRequest[] = [];
  peakInFlight = 0;

  private inFlight = 0;
  private readonly metadata: Uint8Array;
  private readonly chunkBytes: number;
  private readonly present = new Map<string, number>();
  private readonly failuresLeft: Map<string, number>;
  private readonly delay: number;

  constructor(options: MemoryZarrOptions) {
    const { shape, chunks, separator = ".", missing = [], fill = () => 0, delay = 0 } = options;
    const { failing = [], failures = Number.POSITIVE_INFINITY } = options;
    const keyOf = (coords: number[]): string => `/${coords.join(separator)}`;
    this.metadata = new TextEncoder().encode(
      JSON.stringify({
        zarr_format: 2,
        shape,
        chunks,
        dtype: "|u1",
        compressor: null,
        fill_value: 0,
        filters: null,
        order: "C",
        dimension_separator: separator,
      }),
    );
    this.chunkBytes = chunks.reduce((product, size) => product * size, 1);
    this.failuresLeft = new Map(failing.map((coords) => [keyOf(coords), failures]));
    this.delay = delay;

    const absent = new Set(missing.map(keyOf));
    const grid = shape.map((size, axis) => Math.ceil(size / chunks[axis]));
    const everyChunk = grid.reduce<number[][]>(
      (coords, count) => coords.flatMap((head) => Array.from({ length: count }, (_, index) => [...head, index])),
      [[]],
    );
    for (const coords of everyChunk) {
      if (!absent.has(keyOf(coords))) {
        this.present.set(keyOf(coords), fill(coords));
      }
    }
  }

  get(key: zarr.AbsolutePath, options?: RequestInit): Promise<Uint8Array | undefined> {
    return this.answer({ key }, options);
  }

  getRange(key: zarr.AbsolutePath, range: zarr.RangeQuery, options?: RequestInit): Promise<Uint8Array | undefined> {
    return this.answer({ key, range }, options);
  }

  private async answer(request: LoggedRequest, options?: RequestInit): Promise<Uint8Array | undefined> {
    this.requests.push(request);
    this.inFlight += 1;
    this.peakInFlight = Math.max(this.peakInFlight, this.inFlight);
    try {
      await this.wait(options?.signal);
      const file = this.read(request.key);
      if (file === undefined || request.range === undefined) {
        return file;
      }
      const { range } = request;

      return "suffixLength" in range
        ? file.slice(file.length - range.suffixLength)
        : file.slice(range.offset, range.offset + range.length);
    } finally {
      this.inFlight -= 1;
    }
  }

  private read(key: string): Uint8Array | undefined {
    if (key === "/.zarray") {
      return this.metadata;
    }
    const failuresLeft = this.failuresLeft.get(key) ?? 0;
    if (failuresLeft > 0) {
      this.failuresLeft.set(key, failuresLeft - 1);
      throw new Error("Unexpected response status 403");
    }

    const value = this.present.get(key);

    return value === undefined ? undefined : new Uint8Array(this.chunkBytes).fill(value);
  }

  private wait(signal: AbortSignal | null | undefined): Promise<void> {
    signal?.throwIfAborted();
    if (this.delay === 0) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const stop = (): void => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", stop);
        resolve();
      }, this.delay);
      signal?.addEventListener("abort", stop, { once: true });
    });
  }
}
