import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import type { ZarrPixelSource } from "../src/ZarrPixelSource";
import { describePixelSource } from "../src/state";

// Only what describePixelSource passes through; it never reads the levels itself.
const levels = [{ shape: [1, 3, 5, 512, 512] }, { shape: [1, 3, 5, 256, 256] }] as unknown as ZarrPixelSource[];

const fieldOfView = {
  loader: levels,
  model_matrix: new Matrix4().scale([2.74, 2.74, 1]),
  axis_labels: ["t", "c", "z", "y", "x"],
  channel_axis: 1,
  names: ["DAPI", "GFP", "mCherry"],
};

// Two channels on screen, mCherry listed before DAPI, both at z 3 and t 0.
const layerProps = {
  selections: [
    [0, 2, 3, 0, 0],
    [0, 0, 3, 0, 0],
  ],
  colors: [
    [255, 0, 0],
    [0, 0, 255],
  ] as [number, number, number][],
  channelsVisible: [true, false],
  contrastLimits: [
    [10, 200],
    [0, 255],
  ] as [number, number][],
  opacity: 0.8,
};

test("Channels are named by the channel they show, not by their place in the panel", () => {
  expect(describePixelSource(fieldOfView, layerProps)?.channels).toEqual([
    { selection: [0, 2, 3, 0, 0], name: "mCherry", color: [255, 0, 0], visible: true, contrastLimits: [10, 200] },
    { selection: [0, 0, 3, 0, 0], name: "DAPI", color: [0, 0, 255], visible: false, contrastLimits: [0, 255] },
  ]);
});

test("The levels, matrix and axes are the image's own", () => {
  const info = describePixelSource(fieldOfView, layerProps);
  expect(info?.levels).toBe(levels);
  expect(info?.modelMatrix).toBe(fieldOfView.model_matrix);
  expect(info?.axisLabels).toEqual(["t", "c", "z", "y", "x"]);
});

test("The opacity is the image's, as the panel sets it", () => {
  expect(describePixelSource(fieldOfView, layerProps)?.opacity).toBe(0.8);
});

test("An image without a channel axis has the one channel the file names", () => {
  const single = { ...fieldOfView, axis_labels: ["y", "x"], channel_axis: null, names: ["channel_0"] };
  const info = describePixelSource(single, {
    selections: [[0, 0]],
    colors: [[255, 255, 255]],
    channelsVisible: [true],
    contrastLimits: [[0, 255]],
    opacity: 1,
  });
  expect(info?.channels.map((channel) => channel.name)).toEqual(["channel_0"]);
});

test("A grid has no single image to read", () => {
  expect(describePixelSource({ ...fieldOfView, loaders: [] }, layerProps)).toBeNull();
});
