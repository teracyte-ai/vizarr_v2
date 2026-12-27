/** A label value and its color, as an entry of the viewer's color tables. */
export interface LabelColor {
  labelValue: number;
  rgba: readonly [r: number, g: number, b: number, a: number];
}

/**
 * How a position in the frame becomes one in the label's area, both in pixels:
 * x = a * X + c * Y + e, and y = b * X + d * Y + f.
 */
export type ToArea = [a: number, b: number, c: number, d: number, e: number, f: number];

/** The color a label value is drawn in. */
export type ColorOf = (value: number) => readonly [r: number, g: number, b: number];

const BLACK = [0, 0, 0] as const;

/** The longest row the viewer's color table can have on most graphics cards. A longer table takes several. */
const TABLE_WIDTH = 16384;

/**
 * Each label value's color, by the viewer's rules. The table reaches up to its largest value, and a
 * value in it without an entry is black. A larger one starts over from the beginning, or from the
 * last row's when the table has several. The entries' alpha is not used. Two cases differ from the
 * viewer. It rounds values above 16,777,216, and it uses its default colors for a table too large
 * for the graphics card.
 */
export function labelColors(table: ReadonlyArray<LabelColor>): ColorOf {
  const colors = new Map(table.map(({ labelValue, rgba: [r, g, b] }) => [labelValue, [r, g, b] as const]));
  const size = table.reduce((largest, { labelValue }) => Math.max(largest, labelValue), 0) + 1;
  const width = Math.min(size, TABLE_WIDTH);
  const lastRow = Math.ceil(size / width) - 1;

  return (value) => {
    const row = Math.min(Math.floor(value / width), lastRow);

    return colors.get(row * width + (value % width)) ?? BLACK;
  };
}

/** One label's pixels, and how to draw them over a frame. */
export interface FrameLabel {
  /** The label values of the area that was read, row by row. */
  data: ArrayLike<number>;
  /** That area's size, in the label's pixels. */
  box: { width: number; height: number };
  toArea: ToArea;
  opacity: number;
  colorOf: ColorOf;
}

/**
 * Draws a label over a finished frame, given as RGBA. Each of the frame's pixels takes the one label value
 * at its center, so a label keeps its hard edges when it is enlarged, as in the viewer. A value of
 * 0 or below is no label.
 */
export function drawLabel(
  label: FrameLabel,
  { width, height }: { width: number; height: number },
  out: Uint8ClampedArray,
): void {
  const { data, box, opacity, colorOf } = label;
  const [a, b, c, d, e, f] = label.toArea;
  const kept = 1 - opacity;
  // Most pixels have the value of the one before, whose color is then at hand.
  let last = 0;
  let color: ReturnType<ColorOf> = BLACK;

  for (let y = 0; y < height; y += 1) {
    const startX = c * (y + 0.5) + e;
    const startY = d * (y + 0.5) + f;
    for (let x = 0; x < width; x += 1) {
      const column = Math.floor(a * (x + 0.5) + startX);
      const row = Math.floor(b * (x + 0.5) + startY);
      if (column < 0 || row < 0 || column >= box.width || row >= box.height) {
        continue;
      }
      const value = data[row * box.width + column];
      if (value <= 0) {
        continue;
      }
      if (value !== last) {
        last = value;
        color = colorOf(value);
      }
      const pixel = (y * width + x) * 4;
      out[pixel] = out[pixel] * kept + color[0] * opacity;
      out[pixel + 1] = out[pixel + 1] * kept + color[1] * opacity;
      out[pixel + 2] = out[pixel + 2] * kept + color[2] * opacity;
    }
  }
}
