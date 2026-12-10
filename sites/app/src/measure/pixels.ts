import type { Matrix4 } from "math.gl";

/** A position in the full resolution image, in whole pixels (column, then row). */
export type Pixel = [x: number, y: number];

/** The physical size of one full resolution pixel. */
export interface PixelSize {
  x: number;
  y: number;
  /** Unit symbol, such as "µm". */
  unit: string;
  /** False when the file gives no usable size and default stands in. */
  fromFile: boolean;
}

export const DEFAULT_PIXEL_SIZE: PixelSize = { x: 2.74, y: 2.74, unit: "µm", fromFile: false };

/**
 * Length units a file may name, by the symbol shown.
 */
const UNIT_SYMBOLS = new Map<string, string>([
  ["micrometer", "µm"],
  ["micrometre", "µm"],
  ["µm", "µm"],
  ["μm", "µm"],
  ["um", "µm"],
]);

interface PhysicalSize {
  size: number;
  unit: string;
}

/**
 * The file's pixel size, from its full resolution level, or the default. A size whose
 * unit is missing or not a length we know is not trusted as one.
 * A file without a scale can still report a size of 1 with no unit.
 */
export function pixelSizeOf(level: { meta?: { physicalSizes?: { [axis: string]: PhysicalSize } } }): PixelSize {
  const x = level.meta?.physicalSizes?.x;
  const y = level.meta?.physicalSizes?.y ?? x;
  const unit = x ? UNIT_SYMBOLS.get(x.unit.trim()) : undefined;
  if (!x || !y || !unit || !(x.size > 0) || !(y.size > 0)) {
    return DEFAULT_PIXEL_SIZE;
  }

  return { x: x.size, y: y.size, unit, fromFile: true };
}

/** What locating a pixel needs from the viewer's pixel source. */
interface ImageGeometry {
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
 * Turns a world coordinate, as the viewer reports the pointer, into the full resolution
 * pixel that contains it, or null outside the image.
 */
export function pixelLocator(image: ImageGeometry): (coordinate: [number, number]) => Pixel | null {
  const worldToPixel = image.modelMatrix.clone().invert();
  const [width, height] = imageSize(image);

  return (coordinate) => {
    const [x, y] = worldToPixel.transformAsPoint([coordinate[0], coordinate[1], 0]);
    if (!(x >= 0 && y >= 0 && x < width && y < height)) {
      return null;
    }

    return [Math.floor(x), Math.floor(y)];
  };
}
