import { expect, test } from "vitest";
import {
  type DrawnLine,
  clampToImage,
  formatLength,
  formatMean,
  isOnImage,
  lineLabel,
  lineLength,
  lineSamples,
  planeKey,
  planeOf,
} from "../../src/measure/line";
import type { PixelSize } from "../../src/measure/pixels";

const HALF_MICRON: PixelSize = { x: 0.5, y: 0.5, unit: "µm", fromFile: true };

test("A 40 pixel line at 0.5 µm a pixel is 20 µm long", () => {
  expect(
    lineLength(
      [
        [10, 10],
        [50, 10],
      ],
      HALF_MICRON,
    ),
  ).toEqual({ pixels: 40, physical: 20 });
});

test("Pixels that are not square are scaled per axis before measuring", () => {
  const { pixels, physical } = lineLength(
    [
      [0, 0],
      [3, 2],
    ],
    { x: 1, y: 2, unit: "µm", fromFile: true },
  );
  expect(pixels).toBeCloseTo(Math.sqrt(13), 12);
  expect(physical).toBe(5);
});

test("A line is sampled once per pixel of its length, both ends included", () => {
  expect(
    lineSamples(
      [
        [0.5, 0.5],
        [3.5, 0.5],
      ],
      [10, 10],
    ),
  ).toEqual([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ]);
});

test("A line ending on the image's far edge reads the last column there", () => {
  expect(
    lineSamples(
      [
        [8.2, 1.5],
        [10, 1.5],
      ],
      [10, 10],
    ),
  ).toEqual([
    [8, 1],
    [9, 1],
    [9, 1],
  ]);
});

test("A line shorter than a pixel still takes two samples", () => {
  expect(
    lineSamples(
      [
        [5.3, 5.3],
        [5.6, 5.4],
      ],
      [10, 10],
    ),
  ).toEqual([
    [5, 5],
    [5, 5],
  ]);
});

test("A line starts only on the image, and stops at its edge when dragged past it", () => {
  expect(isOnImage([0, 0], [10, 10])).toBe(true);
  expect(isOnImage([10, 5], [10, 10])).toBe(false);
  expect(isOnImage([-0.1, 5], [10, 10])).toBe(false);
  expect(clampToImage([12, -3], [10, 10])).toEqual([10, 0]);
});

test("A plane is every axis but the channel, y and x", () => {
  expect(planeOf([1, 2, 3, 0, 0], ["t", "c", "z", "y", "x"])).toEqual([
    ["t", 1],
    ["z", 3],
  ]);
  expect(planeOf([0, 0], ["y", "x"])).toEqual([]);
  expect(
    planeKey([
      ["t", 1],
      ["z", 3],
    ]),
  ).not.toBe(
    planeKey([
      ["t", 1],
      ["z", 2],
    ]),
  );
});

test("Lengths show in physical units to two decimals and in pixels to one", () => {
  expect(formatLength({ pixels: 40, physical: 20 }, "µm")).toBe("20.00 µm (40.0 px)");
  expect(formatLength({ pixels: 450.56, physical: 1234.567 }, "µm")).toBe("1,234.57 µm (450.6 px)");
});

test("Means keep four significant figures, or one decimal from 100 up", () => {
  expect(formatMean(87.2549)).toBe("87.25");
  expect(formatMean(3000)).toBe("3,000");
  expect(formatMean(260325.108696)).toBe("260,325.1");
});

const line: DrawnLine = {
  id: 1,
  segment: [
    [10, 10],
    [50, 10],
  ],
  plane: [
    ["t", 0],
    ["z", 2],
  ],
  channels: ["Cells", "Noise"],
  means: [3000, 249.26],
  failed: false,
};

test("On its own plane a label gives the length and each channel's mean", () => {
  expect(lineLabel(line, true, HALF_MICRON)).toBe("20.00 µm (40.0 px)\nCells 3,000\nNoise 249.3");
  expect(lineLabel({ ...line, means: null }, true, HALF_MICRON)).toBe("20.00 µm (40.0 px)\nCells ...\nNoise ...");
  expect(lineLabel({ ...line, means: null, failed: true }, true, HALF_MICRON)).toBe(
    "20.00 µm (40.0 px)\nCells not read\nNoise not read",
  );
});

test("On another plane a label names the line's plane instead of its values", () => {
  expect(lineLabel(line, false, HALF_MICRON)).toBe("t 0, z 2");
});
