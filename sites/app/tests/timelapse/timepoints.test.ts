import { describe, expect, it } from "vitest";

import {
  DEFAULT_FPS,
  FPS_OPTIONS,
  allTimepoints,
  timepointCount,
  toggleTimepoint,
  videoSeconds,
} from "../../src/timelapse/timepoints";

describe("timepointCount", () => {
  it("reads the t axis of the full resolution level", () => {
    expect(timepointCount({ axisLabels: ["t", "c", "z", "y", "x"], levels: [{ shape: [20, 3, 1, 4200, 5000] }] })).toBe(
      20,
    );
  });

  it("counts one timepoint when there is no t axis", () => {
    expect(timepointCount({ axisLabels: ["c", "y", "x"], levels: [{ shape: [3, 40, 48] }] })).toBe(1);
  });
});

describe("allTimepoints", () => {
  it("lists every timepoint from 0", () => {
    expect(allTimepoints(4)).toEqual([0, 1, 2, 3]);
    expect(allTimepoints(0)).toEqual([]);
  });
});

describe("toggleTimepoint", () => {
  it("adds a timepoint in its place, so the video never steps back", () => {
    expect(toggleTimepoint([4, 6, 8], 5)).toEqual([4, 5, 6, 8]);
  });

  it("takes out a timepoint that was chosen", () => {
    expect(toggleTimepoint([4, 5, 6], 5)).toEqual([4, 6]);
  });
});

describe("FPS_OPTIONS", () => {
  it("offers the default speed, or the card would show another one", () => {
    expect(FPS_OPTIONS).toContain(DEFAULT_FPS);
  });
});

describe("videoSeconds", () => {
  it("divides the frames by the speed", () => {
    expect(videoSeconds(23, 5)).toBeCloseTo(4.6);
  });
});
