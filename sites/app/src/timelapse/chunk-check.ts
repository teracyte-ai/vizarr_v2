import type * as zarr from "zarrita";

import type { Box } from "./box";
import { MAX_REQUESTS, type RangeReadable, limitRequests, openArray, retrying } from "./stores";

/**
 * Pieces being checked at once. Starting them all together would freeze the page when there are
 * thousands. Far more than `MAX_REQUESTS`, as one waiting to be asked for again keeps its place.
 */
const MAX_CHECKS = 64;

/** A piece of the image that the storage does not have. Only a 404 means that. */
export class MissingChunkError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`The image has no piece at ${key}`);
    this.name = "MissingChunkError";
    this.key = key;
  }
}

/** Thrown by the probe when a piece exists, so that zarrita stops before decoding it. */
class ChunkPresent extends Error {
  constructor(key: string) {
    super(`The image has a piece at ${key}`);
    this.name = "ChunkPresent";
  }
}

/** Files that describe an array or a group, rather than hold its pixels. */
const METADATA_FILES = [".zarray", ".zattrs", ".zgroup", "zarr.json"];

function isMetadata(key: string): boolean {
  return METADATA_FILES.some((name) => key.endsWith(`/${name}`));
}

/** Whole numbers from `first` to `last`, both included. */
function wholeNumbers(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, k) => first + k);
}

/**
 * The chunks of one plane that a box touches, each given by its index along every axis.
 * `selection` names the plane, with an index on every axis but y and x, which the box spans
 * instead. The box is in the array's own pixels, and any part of it outside the array is
 * left out.
 */
export function chunkCoordsForBox(
  box: Box,
  selection: ReadonlyArray<number>,
  shape: ReadonlyArray<number>,
  chunks: ReadonlyArray<number>,
  axisLabels: ReadonlyArray<string>,
): number[][] {
  const perAxis = axisLabels.map((label, axis): number[] => {
    if (label === "x" || label === "y") {
      const [start, length] = label === "x" ? [box.x, box.width] : [box.y, box.height];
      const first = Math.max(start, 0);
      const last = Math.min(start + length, shape[axis]) - 1;

      return last < first ? [] : wholeNumbers(Math.floor(first / chunks[axis]), Math.floor(last / chunks[axis]));
    }
    const index = selection[axis];
    if (!(index >= 0 && index < shape[axis])) {
      throw new RangeError(`Index ${index} is outside the ${label} axis, which has ${shape[axis]}`);
    }

    return [Math.floor(index / chunks[axis])];
  });

  return perAxis.reduce<number[][]>(
    (coords, indices) => coords.flatMap((head) => indices.map((index) => [...head, index])),
    [[]],
  );
}

/**
 * A store that says whether each piece exists, without downloading it. It asks for a piece's
 * first byte only, and throws the answer, `ChunkPresent` or `MissingChunkError`, so that
 * zarrita neither decodes a piece nor fills a missing one with zeros. Metadata passes
 * through, so zarrita still works out the pieces' names itself, for any zarr version.
 */
export function probeStore(store: RangeReadable): zarr.AsyncReadable<RequestInit> {
  return {
    get: async (key, options) => {
      if (isMetadata(key)) {
        return store.get(key, options);
      }
      const firstByte = await store.getRange(key, { offset: 0, length: 1 }, options);
      throw firstByte === undefined ? new MissingChunkError(key) : new ChunkPresent(key);
    },
  };
}

/**
 * A store in which a missing piece is an error, a `MissingChunkError`, where zarrita would fill
 * it with zeros and draw it black. Metadata passes through, as zarrita asks for files that may
 * not be there to find out the zarr version.
 */
export function strictStore(store: RangeReadable): zarr.AsyncReadable<RequestInit> {
  return {
    get: async (key, options) => {
      const bytes = await store.get(key, options);
      if (bytes === undefined && !isMetadata(key)) {
        throw new MissingChunkError(key);
      }

      return bytes;
    },
  };
}

/** What to check: The same area at every timepoint, in every visible channel. */
export interface MissingCheckRequest {
  /** The area, in the pixels of the level the store reads. */
  box: Box;
  /** Each visible channel's index on every axis, as the viewer selects it. Its t is replaced by each timepoint. */
  selections: ReadonlyArray<ReadonlyArray<number>>;
  axisLabels: ReadonlyArray<string>;
  timepoints: ReadonlyArray<number>;
  signal?: AbortSignal;
}

/**
 * The timepoints at which a piece the box needs is missing, in any of the channels.
 *
 * Only 404 counts as missing. Any other failure, such as refused access or a dropped
 * connection, is tried again, and rejects the whole check when it lasts, so that it can never
 * pass for a missing image. No more than `MAX_REQUESTS` requests run at once, not counting
 * those waiting to be sent again, and aborting the signal drops the ones still waiting.
 */
export async function findMissingTimepoints(store: RangeReadable, request: MissingCheckRequest): Promise<Set<number>> {
  const { box, selections, axisLabels, timepoints, signal } = request;
  signal?.throwIfAborted();
  const tAxis = axisLabels.indexOf("t");
  if (tAxis === -1) {
    throw new Error("The image has no t axis");
  }

  // Drops the requests still waiting when the caller aborts, or when one request fails.
  const controller = new AbortController();
  const stop = (): void => controller.abort(signal?.reason);
  signal?.addEventListener("abort", stop, { once: true });

  try {
    const arr = await openArray(probeStore(retrying(limitRequests(store, MAX_REQUESTS), controller.signal)));
    const checks = timepoints.flatMap((t) =>
      selections.flatMap((selection) => {
        const plane = selection.map((index, axis) => (axis === tAxis ? t : index));

        return chunkCoordsForBox(box, plane, arr.shape, arr.chunks, axisLabels).map((coords) => ({ t, coords }));
      }),
    );

    const missing = new Set<number>();
    // Shared, so that each piece goes to whichever worker is free first.
    const queue = checks.values();
    const work = async (): Promise<void> => {
      for (const { t, coords } of queue) {
        try {
          await arr.getChunk(coords, { signal: controller.signal });
        } catch (error) {
          if (error instanceof MissingChunkError) {
            missing.add(t);
          } else if (!(error instanceof ChunkPresent)) {
            controller.abort(error);
            throw error;
          }
        }
      }
    };
    await Promise.all(Array.from({ length: MAX_CHECKS }, work));

    return missing;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}
