import { expect, test } from "vitest";
import { createMoveDetector } from "../src/navigation";

const plate = "https://example.com/plate.zarr";
const well = `${plate}/A/1`;

test("Opening a well is a move, and so is arriving back at the plate", () => {
  const hasMoved = createMoveDetector();
  expect(hasMoved(plate, [])).toBe(true);
  expect(hasMoved(well, [plate])).toBe(true);
  expect(hasMoved(plate, [])).toBe(true);
});

test("Repeating the image being left is not a move, so Back is not undone", () => {
  const hasMoved = createMoveDetector();
  hasMoved(plate, []);
  hasMoved(well, [plate]);
  // Back: the app asks for the plate, and the viewer reports the well until it has loaded.
  expect(hasMoved(well, [plate])).toBe(false);
  expect(hasMoved(plate, [])).toBe(true);
});

test("The same image reached by another trail is a move", () => {
  const hasMoved = createMoveDetector();
  expect(hasMoved(well, [])).toBe(true);
  expect(hasMoved(well, [plate])).toBe(true);
});
