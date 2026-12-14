import { expect, test } from "vitest";
import { formatPosition, formatValue, readoutPosition } from "../../src/measure/readout";

const viewport = { width: 1000, height: 800 };

test("In the corner the box sits clear of the panel", () => {
  expect(readoutPosition("corner", 340, [500, 400], viewport)).toEqual({ left: 352, bottom: 12 });
});

test("Beside the pointer the box takes the side with more room", () => {
  expect(readoutPosition("pointer", 340, [100, 80], viewport)).toEqual({ left: 112, top: 92 });
  expect(readoutPosition("pointer", 340, [900, 700], viewport)).toEqual({ right: 112, bottom: 112 });
});

test("Without a pointer position the box falls back to the corner", () => {
  expect(readoutPosition("pointer", 0, null, null)).toEqual({ left: 12, bottom: 12 });
});

test("Whole values are shown in full, others to four significant figures", () => {
  expect(formatValue(1234)).toBe("1,234");
  expect(formatValue(0.123456)).toBe("0.1235");
});

test("A position gives the pixel and its center in physical units", () => {
  expect(formatPosition([10, 20], { x: 2, y: 3, unit: "µm" })).toBe("x 10, y 20 (21.0, 61.5 µm)");
  expect(formatPosition([10, 20], null)).toBe("x 10, y 20");
});
