import { describe, expect, it } from "vitest";

import { type FrameChannel, type FrameLayout, colorFrame, shownOpacity } from "../../src/timelapse/color";

const RED: [number, number, number] = [255, 0, 0];

/** The RGB of every pixel, for an area as wide as `data` unless the layout says otherwise. */
function color(channels: FrameChannel[], layout: Partial<FrameLayout> = {}): number[][] {
  const box = layout.box ?? { width: channels[0].data.length, height: 1 };
  const full = { box, scale: 1, width: box.width, height: box.height, opacity: 1, ...layout };
  // Not zero, so that a pixel left untouched shows.
  const out = new Uint8ClampedArray(full.width * full.height * 4).fill(77);
  colorFrame(channels, full, out);

  return Array.from({ length: full.width * full.height }, (_, pixel) => {
    expect(out[pixel * 4 + 3]).toBe(255);
    return [...out.slice(pixel * 4, pixel * 4 + 3)];
  });
}

describe("colorFrame", () => {
  it("runs from black at the low limit to full color at the high one, and no further", () => {
    const channel = { data: [0, 50, 100, 150, 200], color: RED, contrastLimits: [50, 150] as const };

    expect(color([channel]).map(([red]) => red)).toEqual([0, 0, 128, 255, 255]);
  });

  it("adds channels up, to full brightness at most", () => {
    const orange = { data: [255], color: [200, 100, 0] as const, contrastLimits: [0, 255] as const };

    expect(color([orange, orange])).toEqual([[255, 200, 0]]);
  });

  it("keeps the other channels when one's limits are equal", () => {
    const flat = { data: [9, 10, 11], color: RED, contrastLimits: [10, 10] as const };
    const blue = { data: [255, 255, 255], color: [0, 0, 255] as const, contrastLimits: [0, 255] as const };

    expect(color([flat, blue])).toEqual([
      [0, 0, 255],
      [0, 0, 255],
      [255, 0, 255],
    ]);
  });

  it("handles 16-bit values", () => {
    const channel = { data: Uint16Array.of(1000, 2000, 3000), color: RED, contrastLimits: [1000, 3000] as const };

    expect(color([channel]).map(([red]) => red)).toEqual([0, 128, 255]);
  });

  it("shows a value that is not a number as black, and keeps the other channels", () => {
    const hole = { data: Float32Array.of(Number.NaN), color: RED, contrastLimits: [0, 255] as const };
    const green = { data: [255], color: [0, 255, 0] as const, contrastLimits: [0, 255] as const };

    expect(color([hole, green])).toEqual([[0, 255, 0]]);
  });

  it("darkens by the opacity, after the channels are cut off at full brightness", () => {
    const white = { data: [255], color: [255, 255, 255] as const, contrastLimits: [0, 255] as const };

    expect(color([white, white], { opacity: 0.2 })).toEqual([[51, 51, 51]]);
  });

  it("enlarges by blending each pixel into the next, and leaves out what the frame is short of", () => {
    const channel = { data: [10, 46, 82, 118, 154, 190], color: RED, contrastLimits: [0, 255] as const };
    const layout = { box: { width: 3, height: 2 }, scale: 3, width: 8, height: 6 };
    const top = [10, 10, 20, 36, 46, 56, 72, 82];
    const rows = [0, 0, 30, 78, 108, 108].map((more) => top.map((red) => red + more));

    expect(color([channel], layout).map(([red]) => red)).toEqual(rows.flat());
  });

  it("keeps the channels apart when it enlarges", () => {
    const limits = [0, 255] as const;
    const red = { data: [90, 0], color: RED, contrastLimits: limits };
    const blue = { data: [0, 90], color: [0, 0, 255] as const, contrastLimits: limits };

    expect(color([red, blue], { box: { width: 2, height: 1 }, scale: 3, width: 6, height: 2 }).slice(0, 6)).toEqual([
      [90, 0, 0],
      [90, 0, 0],
      [65, 0, 25],
      [25, 0, 65],
      [0, 0, 90],
      [0, 0, 90],
    ]);
  });

  it("blends a value that is not a number as black, so that it does not spread", () => {
    const channel = { data: Float32Array.of(Number.NaN, 90), color: RED, contrastLimits: [0, 255] as const };
    const layout = { box: { width: 2, height: 1 }, scale: 3, width: 6, height: 2 };

    expect(
      color([channel], layout)
        .slice(0, 6)
        .map(([red]) => red),
    ).toEqual([0, 0, 25, 65, 90, 90]);
  });

  it("leaves the second pixel of a side widened from 1 to 2 black", () => {
    const channel = { data: [200, 200], color: RED, contrastLimits: [0, 255] as const };

    expect(color([channel], { box: { width: 1, height: 2 }, width: 2, height: 2 }).map(([red]) => red)).toEqual([
      200, 0, 200, 0,
    ]);
  });
});

describe("shownOpacity", () => {
  // What the viewer's own layers drew for a white pixel of 200 over black, read back from the canvas.
  it.each([
    { opacity: 1, several: 200, one: 200 },
    { opacity: 0.8, several: 198, one: 180 },
    { opacity: 0.5, several: 185, one: 146 },
    { opacity: 0.2, several: 146, one: 96 },
  ])("matches the viewer at $opacity", ({ opacity, several, one }) => {
    // The canvas rounds once per layer, so the two can be 1 apart.
    expect(Math.abs(200 * shownOpacity(opacity, 5) - several)).toBeLessThanOrEqual(1);
    expect(Math.abs(200 * shownOpacity(opacity, 1) - one)).toBeLessThanOrEqual(1);
  });

  it("hides an image at 0", () => {
    expect(shownOpacity(0, 5)).toBe(0);
  });
});
