import type { Pixel, PixelSize, Point } from "./pixels";

/** A straight line between two positions in the full resolution image, start first. */
export type Segment = [start: Point, end: Point];

/**
 * Where an image plane sits in the stack. Each axis other than the channel, y, and x,
 * with its index, such as [["t", 0], ["z", 2]]. Empty for an image of one plane.
 */
export type Plane = Array<[axis: string, index: number]>;

/** A color as deck.gl and CSS take it, 0 to 255 per component. */
export type Color = [red: number, green: number, blue: number];

/** The axes a plane is not placed along. "_c" is the color axis of an RGB image. */
const NOT_PLANE_AXES = new Set(["c", "_c", "y", "x"]);

/** Line colors, given out in turn by number, each clear of the others on dark and bright images. */
const LINE_COLORS: Color[] = [
  [255, 167, 38], // Orange
  [38, 198, 218], // Cyan
  [179, 157, 219], // Lavender
  [255, 238, 88], // Yellow
  [102, 187, 106], // Green
  [239, 83, 80], // Red
  [66, 165, 245], // Blue
  [236, 64, 122], // Pink
];

/** A line drawn on the image, and what was measured along it. */
export interface DrawnLine {
  id: number;
  number: number;
  name: string;
  segment: Segment;
  /** The plane it was drawn on. On any other it is shown faded, without its values. */
  plane: Plane;
  /** The channels it was measured in, by name, in the order of `means`. */
  channels: string[];
  /** The mean of each channel along the line, or null until read. */
  means: number[] | null;
  /** True when the pixels along the line could not be read. */
  failed: boolean;
}

/** The plane a channel's selection points at. */
export function planeOf(selection: ReadonlyArray<number>, axisLabels: ReadonlyArray<string>): Plane {
  return axisLabels.flatMap((axis, index): Plane => (NOT_PLANE_AXES.has(axis) ? [] : [[axis, selection[index]]]));
}

/** The same text for the same plane, so planes can be compared. */
export function planeKey(plane: Plane): string {
  return plane.map(([axis, index]) => `${axis}=${index}`).join(",");
}

/** A plane as the viewer's sliders name it, such as "t 0, z 2". Empty for a single plane. */
export function planeName(plane: Plane): string {
  return plane.map(([axis, index]) => `${axis} ${index}`).join(", ");
}

/** The color of the line with this number. */
export function lineColor(number: number): Color {
  return LINE_COLORS[(number - 1) % LINE_COLORS.length];
}

/** The number the next line gets. One past the highest in use, or 1 when there are none. */
export function nextNumber(lines: ReadonlyArray<Pick<DrawnLine, "number">>): number {
  return lines.reduce((highest, line) => Math.max(highest, line.number), 0) + 1;
}

/** A line's number, and its name when it has one, such as "#2 GFP+ cell". */
export function lineTitle(line: Pick<DrawnLine, "number" | "name">): string {
  return line.name ? `#${line.number} ${line.name}` : `#${line.number}`;
}

/** The line's length in pixels. */
export function pixelLength([start, end]: Segment): number {
  return Math.hypot(end[0] - start[0], end[1] - start[1]);
}

/**
 * The line's length in pixels and in physical units. Pixels need not be square, so each
 * axis is scaled before measuring.
 */
export function lineLength([start, end]: Segment, size: PixelSize): { pixels: number; physical: number } {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];

  return { pixels: Math.hypot(dx, dy), physical: Math.hypot(dx * size.x, dy * size.y) };
}

/**
 * The pixels a line's mean is taken over, by the spec's rule: n = round(length in pixels),
 * at least 1. n + 1 samples evenly spaced from end to end. Each reads the pixel that contains
 * it, without interpolation. A line can end on the image's far edge,
 * where the last column or row stands in.
 */
export function lineSamples([start, end]: Segment, [width, height]: [number, number]): Pixel[] {
  const n = Math.max(1, Math.round(Math.hypot(end[0] - start[0], end[1] - start[1])));
  const samples: Pixel[] = [];
  for (let k = 0; k <= n; k += 1) {
    const x = start[0] + ((end[0] - start[0]) * k) / n;
    const y = start[1] + ((end[1] - start[1]) * k) / n;
    samples.push([Math.min(Math.floor(x), width - 1), Math.min(Math.floor(y), height - 1)]);
  }

  return samples;
}

/** Whether a point is on the image, its far edges excluded, as a line has to start there. */
export function isOnImage([x, y]: Point, [width, height]: [number, number]): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

/** The nearest point on the image, so a line dragged past its edge ends on the edge. */
export function clampToImage([x, y]: Point, [width, height]: [number, number]): Point {
  return [Math.min(Math.max(x, 0), width), Math.min(Math.max(y, 0), height)];
}

/** A length in physical units, to two decimals. */
export function formatPhysical(physical: number, unit: string): string {
  return `${physical.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${unit}`;
}

/** A length in pixels, to one decimal. */
export function formatPixel(pixels: number): string {
  return `${pixels.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} px`;
}

/** A length in physical units to two decimals, then in pixels to one. */
export function formatLength({ pixels, physical }: { pixels: number; physical: number }, unit: string): string {
  return `${formatPhysical(physical, unit)} (${formatPixel(pixels)})`;
}

/** A line's length in physical units, or in pixels while the pixel size is not known. */
export function briefLength(segment: Segment, size: PixelSize | null): string {
  return size ? formatPhysical(lineLength(segment, size).physical, size.unit) : formatPixel(pixelLength(segment));
}

/** A line's length in physical units and in pixels, or only in pixels while the pixel size is not known. */
export function fullLength(segment: Segment, size: PixelSize | null): string {
  return size ? formatLength(lineLength(segment, size), size.unit) : formatPixel(pixelLength(segment));
}

/** A mean to four significant figures, or to one decimal from 100 up, never in exponent form. */
export function formatMean(value: number): string {
  return Math.abs(value) >= 100
    ? value.toLocaleString("en-US", { maximumFractionDigits: 1 })
    : value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

/**
 * The text beside a line. On its own plane: Its length, then each channel's mean.
 * On any other plane its values do not apply, so it names the plane the line belongs to.
 */
export function lineLabel(line: DrawnLine, onThisPlane: boolean, size: PixelSize | null): string {
  const detail = onThisPlane ? briefLength(line.segment, size) : planeName(line.plane);

  return `${lineTitle(line)} - ${detail}`;
}

/** Each channel's mean along the line, by name: "..." while it is read, "not read" if that failed. */
export function lineMeans(line: DrawnLine): Array<[name: string, value: string]> {
  return line.channels.map((name, index) => {
    const value = line.means ? formatMean(line.means[index]) : line.failed ? "not read" : "...";

    return [name, value];
  });
}
