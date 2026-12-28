import { describe, expect, it } from "vitest";

import { levelSizes, planOutput } from "../../src/timelapse/output-size";

/** A 5000 × 4200 field of view with levels down to a sixteenth. */
const FOV: Array<[number, number]> = [
  [5000, 4200],
  [2500, 2100],
  [1250, 1050],
  [625, 525],
  [312, 262],
];

describe("planOutput", () => {
  it("enlarges a small box at full resolution by a whole number", () => {
    expect(planOutput({ x: 100, y: 100, width: 300, height: 200 }, FOV)).toEqual({
      level: 0,
      box: { x: 100, y: 100, width: 300, height: 200 },
      scale: 4,
      width: 1200,
      height: 800,
    });
  });

  it("reads a whole field of view from the first level that fits", () => {
    expect(planOutput({ x: 0, y: 0, width: 5000, height: 4200 }, FOV)).toEqual({
      level: 2,
      box: { x: 0, y: 0, width: 1250, height: 1050 },
      scale: 1,
      width: 1250,
      height: 1050,
    });
  });

  it("reads a box exactly 2048 long at full resolution", () => {
    expect(planOutput({ x: 0, y: 0, width: 2048, height: 1000 }, FOV)).toMatchObject({
      level: 0,
      scale: 1,
      width: 2048,
    });
  });

  it("leaves a box between 1024 and 2048 at its size", () => {
    expect(planOutput({ x: 0, y: 0, width: 1500, height: 900 }, FOV)).toMatchObject({ level: 0, scale: 1 });
  });

  it("makes odd sides even", () => {
    expect(planOutput({ x: 0, y: 0, width: 1025, height: 301 }, FOV)).toMatchObject({ width: 1024, height: 300 });
  });

  it("makes a video of a box 1 pixel wide", () => {
    expect(planOutput({ x: 0, y: 0, width: 1, height: 500 }, FOV)).toMatchObject({
      level: 0,
      scale: 3,
      width: 2,
      height: 1500,
    });
  });

  it("uses the coarsest level when the box is too large for every level", () => {
    const sizes: Array<[number, number]> = [
      [10000, 10000],
      [5000, 5000],
    ];

    expect(planOutput({ x: 0, y: 0, width: 10000, height: 10000 }, sizes)).toMatchObject({
      level: 1,
      scale: 1,
      width: 5000,
    });
  });
});

describe("levelSizes", () => {
  it("reads each level's width and height from its shape", () => {
    const image = {
      axisLabels: ["t", "c", "z", "y", "x"],
      levels: [{ shape: [20, 3, 1, 4200, 5000] }, { shape: [20, 3, 1, 2100, 2500] }],
    };

    expect(levelSizes(image)).toEqual([
      [5000, 4200],
      [2500, 2100],
    ]);
  });
});
