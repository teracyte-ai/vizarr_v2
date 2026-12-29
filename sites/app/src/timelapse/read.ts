import * as zarr from "zarrita";

import type { Box } from "./box";
import { strictStore } from "./chunk-check";
import type { JobLabel, TimelapseJob } from "./job";
import { MAX_REQUESTS, type RangeReadable, type StoredArray, openArray, requestLimiter, retrying } from "./stores";

/** Opens the store at an address. */
export type OpenStore = (url: string) => RangeReadable;

/** One of the job's labels, ready to be read. */
interface OpenedLabel {
  arr: StoredArray;
  still: ArrayLike<number> | null;
}

/** The levels a job reads. */
export interface OpenedJob {
  image: StoredArray;
  labels: OpenedLabel[];
}

/** What a job reads at one timepoint, each area row by row. */
export interface TimepointPixels {
  channels: ArrayLike<number>[];
  labels: Array<ArrayLike<number> | null>;
}

/**
 * Opens the levels a job reads. A request that fails is sent again, and no more than `MAX_REQUESTS`
 * run at once, over all levels and not counting those waiting to be sent again. A missing
 * piece of the image is an error. One of a label is left empty, as in the viewer. The signal
 * stops the opening. Each later read brings its own.
 */
export async function openJob(
  job: Pick<TimelapseJob, "levelUrl" | "labels">,
  open: OpenStore,
  signal?: AbortSignal,
): Promise<OpenedJob> {
  const limited = requestLimiter(MAX_REQUESTS);
  const reliable = (url: string): RangeReadable => retrying(limited(open(url)), signal);

  const [image, ...labels] = await Promise.all([
    openArray(strictStore(reliable(job.levelUrl))),
    ...job.labels.map(async (label): Promise<OpenedLabel> => {
      const arr = await openArray(reliable(label.levelUrl));
      const tAxis = label.axisLabels.indexOf("t");
      const isStill = tAxis === -1 || arr.shape[tAxis] === 1;

      return { arr, still: isStill ? await readLabel(arr, label, 0, { signal }) : null };
    }),
  ]);

  return { image, labels };
}

/** The pixels of an area of one plane, row by row. The plane has an index for every axis but y and x. */
async function readArea(
  arr: StoredArray,
  { axisLabels, box }: { axisLabels: ReadonlyArray<string>; box: Box },
  plane: ReadonlyArray<number>,
  opts: RequestInit,
): Promise<ArrayLike<number>> {
  const area = plane.map((index, axis) => {
    switch (axisLabels[axis]) {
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
}

/** The selection at a timepoint. */
function atTimepoint(selection: ReadonlyArray<number>, axisLabels: ReadonlyArray<string>, t: number): number[] {
  return selection.map((index, axis) => (axisLabels[axis] === "t" ? t : index));
}

/** A label's pixels at one timepoint, or null when it has fewer timepoints or planes than the image. */
async function readLabel(
  arr: StoredArray,
  label: JobLabel,
  t: number,
  opts: RequestInit,
): Promise<ArrayLike<number> | null> {
  const plane = atTimepoint(label.selection, label.axisLabels, t);

  return plane.every((index, axis) => index < arr.shape[axis]) ? readArea(arr, label, plane, opts) : null;
}

/**
 * Everything the job shows at one timepoint. Rejects with a `MissingChunkError` when any piece of the
 * image is missing. The first failure stops the timepoint's other requests, as their pixels would
 * not be used.
 */
export async function readTimepoint(
  { image, labels }: OpenedJob,
  job: Pick<TimelapseJob, "axisLabels" | "box" | "channels" | "labels">,
  t: number,
  signal: AbortSignal,
): Promise<TimepointPixels> {
  const others = new AbortController();
  const opts = { signal: AbortSignal.any([signal, others.signal]) };

  try {
    const [channelPixels, labelPixels] = await Promise.all([
      Promise.all(
        job.channels.map(({ selection }) => readArea(image, job, atTimepoint(selection, job.axisLabels, t), opts)),
      ),
      Promise.all(labels.map(({ arr, still }, index) => still ?? readLabel(arr, job.labels[index], t, opts))),
    ]);

    return { channels: channelPixels, labels: labelPixels };
  } catch (error) {
    others.abort(error);
    throw error;
  }
}
