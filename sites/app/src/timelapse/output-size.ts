import type { ImageGeometry } from "../shared";
import { type Box, boxInLevel } from "./box";

/** The longest side a video can have, whatever the image's own size. It keeps frames within what
 * H.264 encoders accept. Larger boxes are read from a coarser level.
 */
export const MAX_LONG_SIDE = 2048;

/** The shortest side a video can have, one 16 x 16 block. The browser's encoder refused every smaller one tried. */
export const MIN_SHORT_SIDE = 16;

/** Where a video's frames are read from, and how large they come out. */
export interface OutputPlan {
  /** The level to read, 0 being full resolution. */
  level: number;
  /** The area in that level's pixels. */
  box: Box;
  /** How many times the area is enlarged, a whole number. */
  scale: number;
  /**
   * The video's size. Both sides are even, as H.264 needs, so a side can be 1 pixel short of
   * the enlarged box. A side of 1 pixel becomes 2, the second one black.
   */
  width: number;
  height: number;
}

/** Each level's width and height, full resolution first. */
export function levelSizes(image: Pick<ImageGeometry, "levels" | "axisLabels">): Array<[number, number]> {
  const x = image.axisLabels.indexOf("x");
  const y = image.axisLabels.indexOf("y");

  return image.levels.map(({ shape }) => [shape[x], shape[y]]);
}

/** The even number at or just below `size`, and at least 2. */
function even(size: number): number {
  return Math.max(2, size - (size % 2));
}

/**
 * Which level a box is read from, and the video's size. The finest level where the box's long
 * side is at most `MAX_LONG_SIDE`, or the coarsest when there is none, which `sizeProblem` tells. The
 * box is then enlarged by the largest whole number that keeps it within that, as small videos look
 * poor once played, and H.264 keeps color at half the size.
 */
export function planOutput(box: Box, sizes: ReadonlyArray<[number, number]>): OutputPlan {
  const inLevels = sizes.map((size) => boxInLevel(box, sizes[0], size));
  const longSide = (area: Box): number => Math.max(area.width, area.height);
  const fits = inLevels.findIndex((area) => longSide(area) <= MAX_LONG_SIDE);
  const level = fits === -1 ? inLevels.length - 1 : fits;
  const read = inLevels[level];
  const scale = Math.max(1, Math.floor(MAX_LONG_SIDE / longSide(read)));

  return { level, box: read, scale, width: even(read.width * scale), height: even(read.height * scale) };
}

/** Why a video can't have this size, in words for the card, or null when it can. */
export function sizeProblem({ width, height }: Pick<OutputPlan, "width" | "height">): string | null {
  if (Math.max(width, height) > MAX_LONG_SIDE) {
    return "This area is too large for a video. Draw a smaller one.";
  }
  if (Math.min(width, height) < MIN_SHORT_SIDE) {
    return "This area is too narrow for a video. Make its shorter side longer.";
  }

  return null;
}
