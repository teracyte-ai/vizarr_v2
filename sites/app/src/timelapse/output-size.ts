import type { ImageGeometry } from "../shared";
import { type Box, boxInLevel } from "./box";

/** The longest side a video can have. Larger boxes are read from a coarser level. */
export const MAX_LONG_SIDE = 2048;

/** A box whose long side is under this is enlarged, as small videos look poor once played. */
export const MIN_LONG_SIDE = 1024;

/** Where a video's frames are read from, and how large they come out. */
export interface OutputPlan {
  /** The level to read, 0 being full resolution. */
  level: number;
  /** The area in that level's pixels. */
  box: Box;
  /** How many times each pixel read is enlarged, a whole number, with no smoothing. */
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
 * side is at most `MAX_LONG_SIDE`, or the coarsest when there is none. A long side under
 * `MIN_LONG_SIDE` is then enlarged by the smallest whole number that reaches it.
 */
export function planOutput(box: Box, sizes: ReadonlyArray<[number, number]>): OutputPlan {
  const inLevels = sizes.map((size) => boxInLevel(box, sizes[0], size));
  const longSide = (area: Box): number => Math.max(area.width, area.height);
  const fits = inLevels.findIndex((area) => longSide(area) <= MAX_LONG_SIDE);
  const level = fits === -1 ? inLevels.length - 1 : fits;
  const read = inLevels[level];
  const scale = longSide(read) < MIN_LONG_SIDE ? Math.ceil(MIN_LONG_SIDE / longSide(read)) : 1;

  return { level, box: read, scale, width: even(read.width * scale), height: even(read.height * scale) };
}
