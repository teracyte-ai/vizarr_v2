import { COORDINATE_SYSTEM, type Layer, PathLayer } from "deck.gl";
import type { Matrix4 } from "math.gl";

import type { Point } from "../shared";
import type { Box } from "./box";

/**
 * The deck.gl layers that draw the box's edge: A dark outline under a light line, so it shows
 * on any image. Positions are in full resolution pixels, and the image's own model matrix
 * places them, as it places the image.
 */
export function boxLayers(box: Box, modelMatrix: Matrix4): Layer[] {
  const { x, y, width, height } = box;
  const edge: Point[] = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
    [x, y],
  ];
  const shared = {
    data: [edge],
    getPath: (path: Point[]) => path,
    modelMatrix,
    coordinateSystem: COORDINATE_SYSTEM.CARTESIAN,
    widthUnits: "pixels" as const,
    jointRounded: true,
    pickable: false,
  };

  return [
    new PathLayer<Point[]>({ ...shared, id: "timelapse-box-outline", getColor: [0, 0, 0, 255], getWidth: 4 }),
    new PathLayer<Point[]>({ ...shared, id: "timelapse-box", getColor: [255, 255, 255, 255], getWidth: 2 }),
  ];
}
