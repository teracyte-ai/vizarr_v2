import { describe, expect, it } from "vitest";

import { levelSizes, planOutput, sizeProblem } from "../../src/timelapse/output-size";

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
      scale: 6,
      width: 1800,
      height: 1200,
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

  it("enlarges a box up to 1024 long, and leaves a longer one at its size", () => {
    expect(planOutput({ x: 0, y: 0, width: 1024, height: 900 }, FOV)).toMatchObject({
      level: 0,
      scale: 2,
      width: 2048,
    });
    expect(planOutput({ x: 0, y: 0, width: 1025, height: 900 }, FOV)).toMatchObject({ level: 0, scale: 1 });
  });

  it("makes odd sides even", () => {
    expect(planOutput({ x: 0, y: 0, width: 1025, height: 301 }, FOV)).toMatchObject({ width: 1024, height: 300 });
  });

  it("makes a video of a box 1 pixel wide", () => {
    expect(planOutput({ x: 0, y: 0, width: 1, height: 500 }, FOV)).toMatchObject({
      level: 0,
      scale: 4,
      width: 4,
      height: 2000,
    });
  });

  it("enlarges an area read from a much coarser level", () => {
    const sizes: Array<[number, number]> = [
      [8000, 8000],
      [2000, 2000],
      [500, 500],
    ];

    expect(planOutput({ x: 0, y: 0, width: 3000, height: 3000 }, sizes)).toEqual({
      level: 1,
      box: { x: 0, y: 0, width: 750, height: 750 },
      scale: 2,
      width: 1500,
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

describe("sizeProblem", () => {
  it("allows a long side of 2048 and no more, either way round", () => {
    expect(sizeProblem({ width: 2048, height: 1000 })).toBeNull();
    expect(sizeProblem({ width: 2050, height: 1000 })).toMatch(/too large/);
    expect(sizeProblem({ width: 1000, height: 2050 })).toMatch(/too large/);
  });

  it("allows a short side of 16 and no less, either way round", () => {
    expect(sizeProblem({ width: 1024, height: 16 })).toBeNull();
    expect(sizeProblem({ width: 1024, height: 14 })).toMatch(/too narrow/);
    expect(sizeProblem({ width: 14, height: 1024 })).toMatch(/too narrow/);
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
