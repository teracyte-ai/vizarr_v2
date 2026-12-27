import { describe, expect, it } from "vitest";

import { type FrameLabel, type LabelColor, drawLabel, labelColors } from "../../src/timelapse/labels";

const RED = [255, 0, 0];
const GREEN = [0, 255, 0];
const BLUE = [0, 0, 255];
const BLACK = [0, 0, 0];

function entry(labelValue: number, [r, g, b]: number[], alpha = 255): LabelColor {
  return { labelValue, rgba: [r, g, b, alpha] };
}

/** A label drawn at the frame's own size, with 1 red, 2 green and 3 blue, unless `overrides` say otherwise. */
function label(data: number[], overrides: Partial<FrameLabel> = {}): FrameLabel {
  return {
    data,
    box: { width: data.length, height: 1 },
    toArea: [1, 0, 0, 1, 0, 0],
    opacity: 1,
    colorOf: labelColors([entry(1, RED), entry(2, GREEN), entry(3, BLUE)]),
    ...overrides,
  };
}

/** The RGB of every pixel once the labels are drawn, in order, over a frame of one color. */
function draw(labels: FrameLabel[], width: number, height = 1, below: number[] = BLACK): number[][] {
  const out = Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => [...below, 255][index % 4]);
  for (const each of labels) {
    drawLabel(each, { width, height }, out);
  }

  return Array.from({ length: width * height }, (_, pixel) => {
    expect(out[pixel * 4 + 3]).toBe(255);
    return [...out.slice(pixel * 4, pixel * 4 + 3)];
  });
}

describe("labelColors", () => {
  it("gives each value its entry's color, whatever its alpha, and black to one without an entry", () => {
    const colorOf = labelColors([entry(1, RED, 0), entry(3, BLUE)]);

    expect([1, 2, 3].map(colorOf)).toEqual([RED, BLACK, BLUE]);
  });

  it("starts over past the largest value", () => {
    const colorOf = labelColors([entry(1, RED), entry(3, BLUE)]);

    expect([4, 5, 7].map(colorOf)).toEqual([BLACK, RED, BLUE]);
  });

  it("uses the last of two entries for one value", () => {
    expect(labelColors([entry(1, RED), entry(1, BLUE)])(1)).toEqual(BLUE);
  });

  it("stays on the last row of a table too long for one", () => {
    // Rows of 16384 values, so 20000 is in the second and last one, and so is what lies past it.
    const colorOf = labelColors([entry(1, RED), entry(20_000, BLUE)]);

    expect([1, 20_000, 16_384 + 20_000, 16_384 + 1].map(colorOf)).toEqual([RED, BLUE, BLUE, BLACK]);
  });
});

describe("drawLabel", () => {
  it("colors the labeled pixels, and leaves those of 0 or below alone", () => {
    expect(draw([label([0, 1, -1, 2])], 4, 1, [9, 8, 7])).toEqual([[9, 8, 7], RED, [9, 8, 7], GREEN]);
  });

  it("lets the image show through, as far as the opacity says", () => {
    expect(draw([label([1], { opacity: 0.25 })], 1, 1, [100, 100, 100])).toEqual([[139, 75, 75]]);
  });

  it("draws a later label over an earlier one", () => {
    const both = [label([1], { opacity: 0.5 }), label([3], { opacity: 0.5 })];

    expect(draw(both, 1)).toEqual([[64, 0, 128]]);
  });

  it("enlarges with hard edges, never blending two labels", () => {
    const enlarged = label([1, 3], { toArea: [1 / 3, 0, 0, 1 / 3, 0, 0] });
    const row = [RED, RED, RED, BLUE, BLUE, BLUE];

    expect(draw([enlarged], 6, 3)).toEqual([...row, ...row, ...row]);
  });

  it("draws nothing where the frame lies outside the label's area", () => {
    const shifted = label([1, 2, 3, 3], { box: { width: 2, height: 2 }, toArea: [1, 0, 0, 1, -1, 0] });

    expect(draw([shifted], 4, 3)).toEqual([
      ...[BLACK, RED, GREEN, BLACK],
      ...[BLACK, BLUE, BLUE, BLACK],
      ...[BLACK, BLACK, BLACK, BLACK],
    ]);
  });

  it("takes the label at the center of each of the frame's pixels", () => {
    expect(draw([label([1, 2], { toArea: [1, 0, 0, 1, -0.4, 0.4] })], 2)).toEqual([RED, GREEN]);
  });

  it("follows a label turned against the image", () => {
    // A quarter turn: the frame's rows run along the label's columns.
    const turned = label([1, 2, 3, 0], { box: { width: 2, height: 2 }, toArea: [0, 1, 1, 0, 0, 0] });

    expect(draw([turned], 2, 2)).toEqual([RED, BLUE, GREEN, BLACK]);
  });
});
