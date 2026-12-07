import { expect, test } from "vitest";
import { showsSingleImage } from "../src/state";

// Only `loaders` matters: a grid (a plate, or a well with several fields) has them, one field of view does not.
const fieldOfView = {};
const grid = { loaders: [] };

test("One field of view can be measured", () => {
  expect(showsSingleImage([fieldOfView])).toBe(true);
});

test("A plate or a multi-field well is a grid, which cannot", () => {
  expect(showsSingleImage([grid])).toBe(false);
});

test("Nothing loaded means nothing to measure", () => {
  expect(showsSingleImage([])).toBe(false);
});

test("The first source decides, as it does for the image bounds", () => {
  expect(showsSingleImage([fieldOfView, grid])).toBe(true);
  expect(showsSingleImage([grid, fieldOfView])).toBe(false);
});
