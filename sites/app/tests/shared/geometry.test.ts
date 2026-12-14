import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import { clampToImage, imagePointLocator, imageSize, isOnImage } from "../../src/shared/geometry";

// t, c, z, y, x: 800 pixels wide and 600 tall.
const levels = [{ shape: [1, 2, 3, 600, 800] }];
const axisLabels = ["t", "c", "z", "y", "x"];

test("The image's size is read from its full resolution levels", () => {
  expect(imageSize({ levels, axisLabels })).toEqual([800, 600]);
});

test("A world position becomes a position in the image that is not rounded", () => {
  const [x, y] = imagePointLocator({ modelMatrix: new Matrix4().scale([2.74, 2.74, 1]) })([10.25 * 2.74, 20.75 * 2.74]);
  expect(x).toBeCloseTo(10.25, 9);
  expect(y).toBeCloseTo(20.75, 9);
});

test("A line starts only on the image, and stops at its edge when dragged past it", () => {
  expect(isOnImage([0, 0], [10, 10])).toBe(true);
  expect(isOnImage([10, 5], [10, 10])).toBe(false);
  expect(isOnImage([-0.1, 5], [10, 10])).toBe(false);
  expect(clampToImage([12, -3], [10, 10])).toEqual([10, 0]);
});
