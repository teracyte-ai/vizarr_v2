/**
 * How much of the way from one pixel to the next an enlarged frame blends over, above 0 and up to 1.
 * The rest keeps the pixel's own color. At 1 the video looks blurry, and near 0 every pixel is a square.
 */
const SMOOTHING = 0.75;

/** One channel's pixels, and how to show them. */
export interface FrameChannel {
  /** The area's values, row by row. */
  data: ArrayLike<number>;
  color: readonly [number, number, number];
  contrastLimits: readonly [min: number, max: number];
}

/**
 * How opaque the viewer really draws an image over black, for the opacity its slider shows. deck.gl
 * applies a gamma to every layer's opacity, and an image with several levels is drawn twice, its
 * tiles over its coarsest level.
 */
export function shownOpacity(opacity: number, levels: number): number {
  const drawn = opacity ** (1 / 2.2);

  return levels > 1 ? 1 - (1 - drawn) ** 2 : drawn;
}

/** How the pixels read become a frame. */
export interface FrameLayout {
  /** The area read, in pixels. */
  box: { width: number; height: number };
  /** How many times the area is enlarged. */
  scale: number;
  /** The frame's size, in pixels. */
  width: number;
  height: number;
  /** From 0 to 1, over black, as `shownOpacity` gives it. */
  opacity: number;
}

/**
 * Colors one frame the way the viewer does, into `out`, as RGBA. An enlarged one is smoothed, as
 * each pixel of a small area would otherwise show as a square.
 */
export function colorFrame(channels: ReadonlyArray<FrameChannel>, layout: FrameLayout, out: Uint8ClampedArray): void {
  const { box, scale } = layout;
  if (scale === 1) {
    colorPixels(channels, layout, out);
    return;
  }
  // Colored first, so that a pixel that is not a number is black by then and leaves its neighbors alone.
  const area = new Uint8ClampedArray(box.width * box.height * 4);
  colorPixels(channels, { ...layout, width: box.width, height: box.height }, area);
  enlarge(area, layout, out);
}

/**
 * Colors the area at its own size. Each value is placed between its channel's contrast limits, from
 * 0 to 1, and multiplies the channel's color. The channels are added up and cut off at full brightness.
 */
function colorPixels(
  channels: ReadonlyArray<FrameChannel>,
  { box, width, height, opacity }: Omit<FrameLayout, "scale">,
  out: Uint8ClampedArray,
): void {
  // The smallest range is the viewer's own, so that equal limits do not divide by zero.
  const ranges = channels.map(({ contrastLimits: [min, max] }) => Math.max(0.0005, max - min));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let red = 0;
      let green = 0;
      let blue = 0;
      // A side of 1 pixel is made 2, as H.264 needs, and the second one stays black.
      if (x < box.width && y < box.height) {
        for (let c = 0; c < channels.length; c += 1) {
          const { data, color, contrastLimits } = channels[c];
          const value = (data[y * box.width + x] - contrastLimits[0]) / ranges[c];
          // NaN, which a float image can hold, is not above 0, so it is black as in the viewer.
          const intensity = value > 0 ? Math.min(1, value) : 0;
          red += intensity * color[0];
          green += intensity * color[1];
          blue += intensity * color[2];
        }
      }
      const pixel = (y * width + x) * 4;
      out[pixel] = Math.min(255, red) * opacity;
      out[pixel + 1] = Math.min(255, green) * opacity;
      out[pixel + 2] = Math.min(255, blue) * opacity;
      out[pixel + 3] = 255;
    }
  }
}

/** The two pixels of the area that a pixel of the frame lies between, and how much of the second it shows, from 0 to 1. */
interface Between {
  first: number;
  second: number;
  weight: number;
}

/**
 * Where each of the frame's `count` pixels along one side lies in the area, whose side is `size`.
 * Measured between pixel centers, so that the image does not shift. Past the outer centers, the
 * outer pixel is used twice.
 */
function between(count: number, size: number, scale: number): Between[] {
  return Array.from({ length: count }, (_, index) => {
    const position = (index + 0.5) / scale - 0.5;
    const before = Math.floor(position);
    const weight = Math.min(1, Math.max(0, (position - before - 0.5) / SMOOTHING + 0.5));

    return { first: Math.max(0, before), second: Math.min(size - 1, before + 1), weight };
  });
}

/** Enlarges the colored area into `out`, blending from each pixel to the next. */
function enlarge(area: Uint8ClampedArray, layout: FrameLayout, out: Uint8ClampedArray): void {
  const { box, scale, width, height } = layout;
  const columns = between(width, box.width, scale);
  const rows = between(height, box.height, scale);

  let next = 0;
  for (const row of rows) {
    const top = row.first * box.width * 4;
    const bottom = row.second * box.width * 4;
    for (const { first, second, weight } of columns) {
      for (let c = 0; c < 4; c += 1) {
        const left = first * 4 + c;
        const right = second * 4 + c;
        const above = area[top + left] + weight * (area[top + right] - area[top + left]);
        const below = area[bottom + left] + weight * (area[bottom + right] - area[bottom + left]);
        out[next] = above + row.weight * (below - above);
        next += 1;
      }
    }
  }
}
