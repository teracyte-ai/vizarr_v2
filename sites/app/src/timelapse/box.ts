import type { Point } from "../shared";

/**
 * A rectangle of whole pixels, `x` and `y` being its top-left pixel. Which resolution level
 * the pixels belong to is up to whoever holds it.
 */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The whole pixels from `start` to `end` along one axis of `size` pixels, as a first pixel and
 * a count. Every pixel the span touches is included, none outside the axis, and at least one.
 */
function cover(start: number, end: number, size: number): [first: number, count: number] {
  const first = Math.min(Math.max(Math.floor(start), 0), size - 1);
  const last = Math.max(Math.min(Math.ceil(end), size), first + 1);

  return [first, last - first];
}

/**
 * The box a drag from `start` to `end` covers, in the full resolution image, whose width and
 * height are `size`. The drag may run in any direction. The box covers every pixel the drag
 * touches, stops at the image's edges, and is at least 1 pixel each way.
 */
export function boxFromDrag(start: Point, end: Point, size: [width: number, height: number]): Box {
  const [x, width] = cover(Math.min(start[0], end[0]), Math.max(start[0], end[0]), size[0]);
  const [y, height] = cover(Math.min(start[1], end[1]), Math.max(start[1], end[1]), size[1]);

  return { x, y, width, height };
}

/**
 * The same area in a level's pixels, given the full resolution image's width and height and
 * the level's. It covers every level pixel the box touches, so nothing in the box is lost.
 */
export function boxInLevel(
  box: Box,
  fullSize: [width: number, height: number],
  levelSize: [width: number, height: number],
): Box {
  const scaleX = fullSize[0] / levelSize[0];
  const scaleY = fullSize[1] / levelSize[1];
  const [x, width] = cover(box.x / scaleX, (box.x + box.width) / scaleX, levelSize[0]);
  const [y, height] = cover(box.y / scaleY, (box.y + box.height) / scaleY, levelSize[1]);

  return { x, y, width, height };
}
