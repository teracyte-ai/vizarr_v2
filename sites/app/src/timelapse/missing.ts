/** The share of the chosen timepoints that may have no image before a video is refused. */
export const MAX_MISSING_FRACTION = 0.25;

/** The fewest frames a video can have. */
export const MIN_FRAMES = 2;

/** Why a video cannot be made. */
export type Refusal = "too-few-frames" | "too-many-missing";

export interface MissingVerdict {
  /** The chosen timepoints that have an image, in order. They become the video's frames. */
  present: number[];
  /** The chosen timepoints that have none, in order. */
  missing: number[];
  /** Why no video can be made, or null when one can. */
  refusal: Refusal | null;
}

/**
 * Whether a video can be made from the chosen timepoints, given the timepoints that have no
 * image. Only the chosen timepoints count, after the range and the step. When both limits
 * are passed, too few frames is the reason given, as it says more.
 */
export function judgeMissing(chosen: ReadonlyArray<number>, missing: ReadonlySet<number>): MissingVerdict {
  const present = chosen.filter((t) => !missing.has(t));
  const absent = chosen.filter((t) => missing.has(t));

  if (present.length < MIN_FRAMES) {
    return { present, missing: absent, refusal: "too-few-frames" };
  }
  if (absent.length / chosen.length > MAX_MISSING_FRACTION) {
    return { present, missing: absent, refusal: "too-many-missing" };
  }

  return { present, missing: absent, refusal: null };
}
