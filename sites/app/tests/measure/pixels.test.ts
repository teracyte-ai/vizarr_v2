import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import { formatPixelSize, imagePointLocator, imageSize, pixelLocator, pixelSizeOf } from "../../src/measure/pixels";

// t, c, z, y, x: 800 pixels wide and 600 tall.
const levels = [{ shape: [1, 2, 3, 600, 800] }];
const axisLabels = ["t", "c", "z", "y", "x"];

test("The image's size is read from its full resolution levels", () => {
  expect(imageSize({ levels, axisLabels })).toEqual([800, 600]);
});

test("A world position lands in the pixel that contains it", () => {
  const locate = pixelLocator({ levels, axisLabels, modelMatrix: new Matrix4().scale([2.74, 2.74, 1]) });
  expect(locate([10.5 * 2.74, 20.5 * 2.74])).toEqual([10, 20]);
});

test("A world position becomes a position in the image that is not rounded", () => {
  const [x, y] = imagePointLocator({ modelMatrix: new Matrix4().scale([2.74, 2.74, 1]) })([10.25 * 2.74, 20.75 * 2.74]);
  expect(x).toBeCloseTo(10.25, 9);
  expect(y).toBeCloseTo(20.75, 9);
});

test("An offset image is located from its own origin", () => {
  const locate = pixelLocator({ levels, axisLabels, modelMatrix: new Matrix4().translate([100, 50, 0]) });
  expect(locate([100.5, 50.5])).toEqual([0, 0]);
});

test("Outside the image there is no pixel", () => {
  const locate = pixelLocator({ levels, axisLabels, modelMatrix: new Matrix4() });
  expect(locate([-0.5, 10])).toBeNull();
  expect(locate([800, 10])).toBeNull();
  expect(locate([10, 600])).toBeNull();
  expect(locate([799.5, 599.5])).toEqual([799, 599]);
});

test("The file's pixel size is used when it is in a length unit", () => {
  const level = {
    meta: { physicalSizes: { x: { size: 0.65, unit: "micrometer" }, y: { size: 0.7, unit: "micrometer" } } },
  };
  expect(pixelSizeOf(level)).toEqual({ x: 0.65, y: 0.7, unit: "µm" });
});

test("Without a pixel size, or without a length unit, there is none", () => {
  expect(pixelSizeOf({})).toBeNull();

  const unitless = { meta: { physicalSizes: { x: { size: 1, unit: "" }, y: { size: 1, unit: "" } } } };
  expect(pixelSizeOf(unitless)).toBeNull();

  const notMetric = { meta: { physicalSizes: { x: { size: 1, unit: "foot" }, y: { size: 1, unit: "foot" } } } };
  expect(pixelSizeOf(notMetric)).toBeNull();
});

test("The card shows the pixel size, and the magnification it was worked out from", () => {
  expect(formatPixelSize({ x: 0.685, y: 0.685, unit: "µm", magnification: 4 })).toBe("0.685 µm/px (4x)");
  expect(formatPixelSize({ x: 0.5, y: 0.5, unit: "µm" })).toBe("0.5 µm/px");
  expect(formatPixelSize({ x: 0.65, y: 0.7, unit: "µm" })).toBe("0.65 × 0.7 µm/px");
});
