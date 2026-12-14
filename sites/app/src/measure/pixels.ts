import { type ImageGeometry, imagePointLocator, imageSize } from "../shared";

/** A position in the full resolution image, in whole pixels (column, then row). */
export type Pixel = [x: number, y: number];

/** The physical size of one full resolution pixel. */
export interface PixelSize {
  x: number;
  y: number;
  /** Unit symbol, such as "µm". */
  unit: string;
  magnification?: number;
}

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
 * The file's pixel size, from its full resolution level, or null without one. A size whose
 * unit is missing or not a length we know is not trusted as one.
 * A file without a scale can still report a size of 1 with no unit.
 */
export function pixelSizeOf(level: { meta?: { physicalSizes?: { [axis: string]: PhysicalSize } } }): PixelSize | null {
  const x = level.meta?.physicalSizes?.x;
  const y = level.meta?.physicalSizes?.y ?? x;
  const unit = x ? UNIT_SYMBOLS.get(x.unit.trim()) : undefined;
  if (!x || !y || !unit || !(x.size > 0) || !(y.size > 0)) {
    return null;
  }

  return { x: x.size, y: y.size, unit };
}

/** The pixel size as the card shows it, with the magnification when it was worked out from one. */
export function formatPixelSize(size: PixelSize): string {
  const value = size.x === size.y ? `${size.x}` : `${size.x} × ${size.y}`;

  return `${value} ${size.unit}/px${size.magnification ? ` (${size.magnification}x)` : ""}`;
}

/**
 * Turns a world coordinate, as the viewer reports the pointer, into the full resolution
 * pixel that contains it, or null outside the image.
 */
export function pixelLocator(image: ImageGeometry): (coordinate: [number, number]) => Pixel | null {
  const toImage = imagePointLocator(image);
  const [width, height] = imageSize(image);

  return (coordinate) => {
    const [x, y] = toImage(coordinate);
    if (!(x >= 0 && y >= 0 && x < width && y < height)) {
      return null;
    }

    return [Math.floor(x), Math.floor(y)];
  };
}
