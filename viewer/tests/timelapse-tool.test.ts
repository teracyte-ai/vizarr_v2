import { expect, test } from "vitest";
import { showsTimeSeries } from "../src/state";

// Axes as OME-Zarr writes them. Only the T axis's length matters here.
const AXES = ["t", "c", "z", "y", "x"];
const timeSeries = { axis_labels: AXES, loader: [{ shape: [24, 3, 1, 64, 64] }] };
const oneTimepoint = { axis_labels: AXES, loader: [{ shape: [1, 3, 1, 64, 64] }] };
const noTimeAxis = { axis_labels: ["c", "y", "x"], loader: [{ shape: [3, 64, 64] }] };
// A grid (a plate, or a well with several fields) has `loaders`, whatever its axes.
const grid = { ...timeSeries, loaders: [] };

test("One field of view with several timepoints can make a time-lapse", () => {
  expect(showsTimeSeries([timeSeries])).toBe(true);
});

test("One timepoint has nothing to play", () => {
  expect(showsTimeSeries([oneTimepoint])).toBe(false);
});

test("An image without a T axis has nothing to play", () => {
  expect(showsTimeSeries([noTimeAxis])).toBe(false);
});

test("A plate or a multi-field well is a grid, which cannot", () => {
  expect(showsTimeSeries([grid])).toBe(false);
});

test("Nothing loaded means no time-lapse", () => {
  expect(showsTimeSeries([])).toBe(false);
});

test("The first source decides, as it does for measuring", () => {
  expect(showsTimeSeries([timeSeries, oneTimepoint])).toBe(true);
  expect(showsTimeSeries([oneTimepoint, timeSeries])).toBe(false);
});
