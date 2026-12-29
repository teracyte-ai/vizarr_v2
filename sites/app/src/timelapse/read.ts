import * as zarr from "zarrita";

import { strictStore } from "./chunk-check";
import type { TimelapseJob } from "./job";
import { MAX_REQUESTS, type RangeReadable, type StoredArray, limitRequests, openArray, retrying } from "./stores";

/**
 * Opens the level a job reads. A missing piece is an error, a request that fails is sent again, and
 * no more than `MAX_REQUESTS` run at once, not counting those waiting to be sent again. The signal
 * stops the opening. Each read brings its own.
 */
export function openLevel(store: RangeReadable, signal?: AbortSignal): Promise<StoredArray> {
  return openArray(strictStore(retrying(limitRequests(store, MAX_REQUESTS), signal)));
}

/**
 * Each channel's pixels in the job's area at one timepoint, row by row. Rejects with a
 * `MissingChunkError` when any piece is missing. The first failure stops the timepoint's other
 * requests, as their pixels would not be used.
 */
export async function readTimepoint(
  arr: StoredArray,
  job: Pick<TimelapseJob, "axisLabels" | "box" | "channels">,
  t: number,
  signal: AbortSignal,
): Promise<ArrayLike<number>[]> {
  const { axisLabels, box, channels } = job;
  const others = new AbortController();
  const opts = { signal: AbortSignal.any([signal, others.signal]) };

  try {
    return await Promise.all(
      channels.map(async ({ selection }) => {
        const area = selection.map((index, axis) => {
          switch (axisLabels[axis]) {
            case "t":
              return t;
            case "y":
              return zarr.slice(box.y, box.y + box.height);
            case "x":
              return zarr.slice(box.x, box.x + box.width);
            default:
              return index;
          }
        });
        const { data } = await zarr.get(arr, area, { opts });

        // 64-bit integers come as BigInts, which cannot be mixed with the numbers of the contrast.
        return data instanceof BigInt64Array || data instanceof BigUint64Array
          ? Float64Array.from(data as Iterable<bigint>, Number)
          : (data as ArrayLike<number>);
      }),
    );
  } catch (error) {
    others.abort(error);
    throw error;
  }
}
