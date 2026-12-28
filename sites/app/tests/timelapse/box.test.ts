import { describe, expect, it } from "vitest";

import { boxFromDrag, boxInLevel } from "../../src/timelapse/box";

const SIZE: [number, number] = [100, 80];

describe("boxFromDrag", () => {
  it("gives the same box dragged up-left as down-right", () => {
    expect(boxFromDrag([60, 50], [10, 20], SIZE)).toEqual(boxFromDrag([10, 20], [60, 50], SIZE));
    expect(boxFromDrag([10, 20], [60, 50], SIZE)).toEqual({ x: 10, y: 20, width: 50, height: 30 });
  });

  it("covers every pixel the drag touches", () => {
    expect(boxFromDrag([2.5, 3.2], [7.1, 8.9], SIZE)).toEqual({ x: 2, y: 3, width: 6, height: 6 });
  });

  it("stops at the image's edges", () => {
    expect(boxFromDrag([-20, -5], [150, 200], SIZE)).toEqual({ x: 0, y: 0, width: 100, height: 80 });
  });

  it("never shrinks to nothing", () => {
    expect(boxFromDrag([3, 4], [3, 4], SIZE)).toEqual({ x: 3, y: 4, width: 1, height: 1 });
    expect(boxFromDrag([100, 80], [100, 80], SIZE)).toEqual({ x: 99, y: 79, width: 1, height: 1 });
  });
});

describe("boxInLevel", () => {
  it("covers the same area in a level 4 times coarser", () => {
    expect(boxInLevel({ x: 5, y: 5, width: 10, height: 10 }, [400, 400], [100, 100])).toEqual({
      x: 1,
      y: 1,
      width: 3,
      height: 3,
    });
  });

  it("keeps the box as it is at full resolution", () => {
    const box = { x: 7, y: 9, width: 30, height: 20 };

    expect(boxInLevel(box, SIZE, SIZE)).toEqual(box);
  });

  it("stays inside a level whose size does not divide evenly", () => {
    expect(boxInLevel({ x: 0, y: 0, width: 5000, height: 4200 }, [5000, 4200], [312, 262])).toEqual({
      x: 0,
      y: 0,
      width: 312,
      height: 262,
    });
  });
});
