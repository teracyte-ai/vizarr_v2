import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import { scrollToShow, viewOfLine } from "../../src/measure/navigate";

const viewport = { width: 1000, height: 800 };

test("Going to a line zooms so it spans half the visible part, centered there", () => {
  // The visible part is 800 wide (1000 less a 200 panel) and 800 tall, so the 100 long
  // line should span 400: four times, zoom 2. Its center, x 50, sits 100 screen pixels
  // right of the canvas' center, which is 25 in world units at that zoom.
  const view = viewOfLine(
    [
      [0, 0],
      [100, 0],
    ],
    new Matrix4(),
    viewport,
    200,
  );
  expect(view.zoom).toBeCloseTo(2, 12);
  expect(view.target[0]).toBeCloseTo(25, 12);
  expect(view.target[1]).toBeCloseTo(0, 12);
});

test("A line is placed by the image's own model matrix", () => {
  // 50 pixels at a scale of 2 is 100 in world units, so the same view as above.
  const view = viewOfLine(
    [
      [0, 0],
      [50, 0],
    ],
    new Matrix4().scale([2, 2, 1]),
    viewport,
    200,
  );
  expect(view.zoom).toBeCloseTo(2, 12);
  expect(view.target[0]).toBeCloseTo(25, 12);
});

test("A line of no length zooms only as far as the limit", () => {
  const view = viewOfLine(
    [
      [5, 5],
      [5, 5],
    ],
    new Matrix4(),
    viewport,
    0,
  );
  expect(view).toEqual({ target: [5, 5], zoom: 8 });
});

test("Going to a slanted line centers it on both axes", () => {
  // From (0, 100) to (120, 260): 200 long, so it spans 400 at zoom 1, centered on
  // (60, 180). The 200 panel moves the target left by 50 at that zoom.
  const view = viewOfLine(
    [
      [0, 100],
      [120, 260],
    ],
    new Matrix4(),
    viewport,
    200,
  );
  expect(view.zoom).toBeCloseTo(1, 12);
  expect(view.target[0]).toBeCloseTo(10, 12);
  expect(view.target[1]).toBeCloseTo(180, 12);
});

test("A row in sight of the list is not scrolled to", () => {
  expect(scrollToShow(28, 56, 154)).toBe(0);
});

test("A row below the list scrolls up just far enough to show its bottom", () => {
  expect(scrollToShow(140, 234, 154)).toBe(80);
});

test("A row above the list scrolls down to its top", () => {
  expect(scrollToShow(-40, -12, 154)).toBe(-40);
});

test("A row taller than the list shows its top", () => {
  expect(scrollToShow(100, 300, 154)).toBe(100);
});
