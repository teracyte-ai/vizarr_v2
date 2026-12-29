import { MissingChunkError } from "./chunk-check";
import { colorFrame } from "./color";
import type { TimelapseJob } from "./job";
import { type MissingVerdict, type Refusal, judgeMissing } from "./missing";
import { openLevel, readTimepoint } from "./read";
import type { RangeReadable } from "./stores";

/** How many timepoints are read at once, so that the network stays busy from one to the next. */
export const READ_AHEAD = 2;

/** Where the frames go. The encoder and the file, or a stand-in for them in tests. */
export interface FrameSink {
  /** Takes the next frame, as RGBA. The pixels are reused afterwards, so it must be done with them. */
  add(rgba: Uint8ClampedArray, index: number): Promise<void>;
  /** The finished file. */
  finish(): Promise<Uint8Array>;
  /** Drops everything. Safe to call at any time. */
  cancel(): void;
}

export interface JobProgress {
  /** Timepoints dealt with, skipped ones included. */
  done: number;
  total: number;
}

export interface JobResult {
  bytes: Uint8Array;
  /** The timepoints left out because they have no image in the area, in order. */
  skipped: number[];
}

/** Thrown when too many timepoints have no image for a video to be made. */
export class RefusedError extends Error {
  readonly refusal: Refusal;

  constructor(refusal: Refusal) {
    super(`No video can be made: ${refusal}`);
    this.name = "RefusedError";
    this.refusal = refusal;
  }
}

export interface RunJobOptions {
  /** The level the job reads. */
  store: RangeReadable;
  sink: FrameSink;
  signal: AbortSignal;
  onProgress?: (progress: JobProgress) => void;
}

/**
 * Makes the video. Reads each timepoint, colors it, and hands it to the sink, in order. A timepoint
 * with a missing piece is skipped whole. Too many of those, a request that still fails after
 * `RETRY_PAUSES`, any other failure, or the signal, and the job stops with that error, having
 * canceled the sink and the requests still running.
 */
export async function runJob(job: TimelapseJob, options: RunJobOptions): Promise<JobResult> {
  const { store, sink, signal, onProgress } = options;
  const chosen = job.frames.map(({ t }) => t);
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);

  try {
    stop.throwIfAborted();
    const arr = await openLevel(store, stop);

    /** The timepoint's pixels, or null when it has no complete image. */
    const read = (t: number): Promise<ArrayLike<number>[] | null> => {
      const pixels = readTimepoint(arr, job, t, stop).catch((error: unknown) => {
        if (error instanceof MissingChunkError) {
          return null;
        }
        throw error;
      });
      // Its turn may come after an earlier one has failed. The error is dealt with there.
      pixels.catch(() => {});

      return pixels;
    };

    const reading: Array<Promise<ArrayLike<number>[] | null>> = [];
    let started = 0;
    const readMore = (): void => {
      while (reading.length < READ_AHEAD && started < chosen.length) {
        reading.push(read(chosen[started]));
        started += 1;
      }
    };

    const missing = new Set<number>();
    const rgba = new Uint8ClampedArray(job.width * job.height * 4);
    let verdict: MissingVerdict = judgeMissing(chosen, missing);
    let frames = 0;
    for (const [index, t] of chosen.entries()) {
      readMore();
      const pixels = await reading[0];
      reading.shift();
      stop.throwIfAborted();
      if (pixels === null) {
        missing.add(t);
        verdict = judgeMissing(chosen, missing);
        // More missing timepoints can only make it worse, so there is no need to read on.
        if (verdict.refusal) {
          throw new RefusedError(verdict.refusal);
        }
      } else {
        readMore();
        colorFrame(
          job.channels.map(({ color, contrastLimits }, c) => ({ data: pixels[c], color, contrastLimits })),
          job,
          rgba,
        );
        await sink.add(rgba, frames);
        frames += 1;
        stop.throwIfAborted();
      }
      onProgress?.({ done: index + 1, total: chosen.length });
    }

    const bytes = await sink.finish();
    stop.throwIfAborted();

    return { bytes, skipped: verdict.missing };
  } catch (error) {
    failed.abort(error);
    sink.cancel();
    throw error;
  }
}
