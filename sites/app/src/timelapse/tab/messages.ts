import { MAX_MISSING_FRACTION, MIN_FRAMES } from "../missing";
import { RefusedError } from "../run-job";
import { READ_FAILURES, ReadError } from "../stores";

/** Why a job stopped, in words for the user. */
export function failureMessage(error: unknown): string {
  if (error instanceof RefusedError) {
    return error.refusal === "too-few-frames"
      ? `Fewer than ${MIN_FRAMES} of the chosen timepoints have an image in this area. Choose more timepoints, or try another area.`
      : `More than ${MAX_MISSING_FRACTION * 100}% of the chosen timepoints have no image in this area. Try another area.`;
  }

  if (error instanceof ReadError && error.failure) {
    return `${READ_FAILURES[error.failure]} Then start a new video.`;
  }

  return `The video could not be made. ${error instanceof Error ? error.message : String(error)}`;
}

/** A file's size in words. */
export function formatBytes(bytes: number): string {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}
