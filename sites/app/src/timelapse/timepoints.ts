import type { ImageGeometry } from "../shared";

/** The video's speed until the user changes it, in frames per second. */
export const DEFAULT_FPS = 5;

/** The speeds the card offers, in frames per second. */
export const FPS_OPTIONS: ReadonlyArray<number> = [1, 2, 5, 10, 15, 30];

/** How many timepoints the image has, or 1 when it has no t axis. */
export function timepointCount(image: Pick<ImageGeometry, "levels" | "axisLabels">): number {
  const t = image.axisLabels.indexOf("t");

  return t === -1 ? 1 : image.levels[0].shape[t];
}

/** Every timepoint of an image with `count` of them, from 0. */
export function allTimepoints(count: number): number[] {
  return Array.from({ length: count }, (_, t) => t);
}

/**
 * The chosen timepoints with `t` added, or taken out if it was there. They stay in ascending
 * order, the order the video plays them in.
 */
export function toggleTimepoint(chosen: ReadonlyArray<number>, t: number): number[] {
  return chosen.includes(t) ? chosen.filter((other) => other !== t) : [...chosen, t].sort((a, b) => a - b);
}

/** How long a video of `frames` frames lasts at `fps` frames per second, in seconds. */
export function videoSeconds(frames: number, fps: number): number {
  return frames / fps;
}
