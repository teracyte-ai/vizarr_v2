import type { Matrix4 } from "math.gl";

/**
 * A position in the full resolution image, in pixels, but not rounded.
 * (0, 0) is the image's top-left corner and (width, height) its bottom-right.
 */
export type Point = [x: number, y: number];

/** What locating a pixel needs from the viewer's pixel source. */
export interface ImageGeometry {
  levels: ReadonlyArray<{ shape: ReadonlyArray<number> }>;
  axisLabels: ReadonlyArray<string>;
  modelMatrix: Matrix4;
}

/** Width and height of the full resolution image, in pixels. */
export function imageSize(image: Pick<ImageGeometry, "levels" | "axisLabels">): [width: number, height: number] {
  const { shape } = image.levels[0];

  return [shape[image.axisLabels.indexOf("x")], shape[image.axisLabels.indexOf("y")]];
}

/**
 * Turns a world coordinate, as the viewer reports the pointer, into a position in the
 * full resolution image. Not rounded, and not limited to the image.
 */
export function imagePointLocator(image: Pick<ImageGeometry, "modelMatrix">): (coordinate: [number, number]) => Point {
  const worldToPixel = image.modelMatrix.clone().invert();

  return (coordinate) => {
    const [x, y] = worldToPixel.transformAsPoint([coordinate[0], coordinate[1], 0]);

    return [x, y];
  };
}

/** Whether a point is on the image, its far edges excluded, as a drag has to start there. */
export function isOnImage([x, y]: Point, [width, height]: [number, number]): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

/** The nearest point on the image, so a drag past its edge ends on the edge. */
export function clampToImage([x, y]: Point, [width, height]: [number, number]): Point {
  return [Math.min(Math.max(x, 0), width), Math.min(Math.max(y, 0), height)];
}
