import { expect, test } from "vitest";
import {
  type DrawnLine,
  briefLength,
  clampToImage,
  formatLength,
  formatMean,
  fullLength,
  isOnImage,
  lineColor,
  lineLabel,
  lineLength,
  lineMeans,
  lineSamples,
  lineTitle,
  nextNumber,
  planeKey,
  planeName,
  planeOf,
} from "../../src/measure/line";
import type { PixelSize } from "../../src/measure/pixels";

const HALF_MICRON: PixelSize = { x: 0.5, y: 0.5, unit: "µm" };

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
    { x: 1, y: 2, unit: "µm" },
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
  id: 7,
  number: 2,
  name: "",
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

test("Lines are numbered on from the highest in use, starting at 1", () => {
  expect(nextNumber([])).toBe(1);
  expect(nextNumber([{ number: 1 }, { number: 4 }, { number: 2 }])).toBe(5);
});

test("Each number has its own color, until the colors run out and repeat", () => {
  const colors = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => lineColor(number).join(","));
  expect(new Set(colors).size).toBe(8);
  expect(lineColor(9)).toEqual(lineColor(1));
});

test("A line is called by its number, and its name when it has one", () => {
  expect(lineTitle(line)).toBe("#2");
  expect(lineTitle({ ...line, name: "GFP+ cell" })).toBe("#2 GFP+ cell");
  expect(planeName(line.plane)).toBe("t 0, z 2");
});

test("On its own plane a label gives the line's title and length", () => {
  expect(lineLabel(line, true, HALF_MICRON)).toBe("#2 - 20.00 µm");
  expect(lineLabel({ ...line, name: "Well" }, true, HALF_MICRON)).toBe("#2 Well - 20.00 µm");
});

test("On another plane a label names the line's plane instead of its length", () => {
  expect(lineLabel(line, false, HALF_MICRON)).toBe("#2 - t 0, z 2");
});

test("Without a pixel size, lengths are in pixels", () => {
  expect(briefLength(line.segment, HALF_MICRON)).toBe("20.00 µm");
  expect(briefLength(line.segment, null)).toBe("40.0 px");
  expect(fullLength(line.segment, HALF_MICRON)).toBe("20.00 µm (40.0 px)");
  expect(fullLength(line.segment, null)).toBe("40.0 px");
  expect(lineLabel(line, true, null)).toBe("#2 - 40.0 px");
});

test("Each channel's mean is listed by name, or marked while read or when it failed", () => {
  expect(lineMeans(line)).toEqual([
    ["Cells", "3,000"],
    ["Noise", "249.3"],
  ]);
  expect(lineMeans({ ...line, means: null })).toEqual([
    ["Cells", "..."],
    ["Noise", "..."],
  ]);
  expect(lineMeans({ ...line, means: null, failed: true })).toEqual([
    ["Cells", "not read"],
    ["Noise", "not read"],
  ]);
});
