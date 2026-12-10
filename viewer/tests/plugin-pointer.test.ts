import { expect, test } from "vitest";
import { pluginPointer, viewerController } from "../src/components/Viewer";

test("A plugin gets the world position under the pointer and where it is on screen", () => {
  expect(pluginPointer({ coordinate: [12.5, 40.25, 0], x: 300, y: 120 })).toEqual({
    coordinate: [12.5, 40.25],
    screen: [300, 120],
  });
});

test("With no world position there is nothing to hand a plugin", () => {
  expect(pluginPointer({ x: 5, y: 5 })).toBeNull();
});

test("Dragging pans unless a plugin takes drags", () => {
  expect(viewerController(false)).toEqual({ keyboard: true, dragPan: true });
  expect(viewerController(true)).toEqual({ keyboard: true, dragPan: false });
});
