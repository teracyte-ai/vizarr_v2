import { describe, expect, it } from "vitest";

import { judgeMissing } from "../../src/timelapse/missing";

/** The timepoints 0 to count - 1. */
function firstTimepoints(count: number): number[] {
  return Array.from({ length: count }, (_, t) => t);
}

describe("judgeMissing", () => {
  it("allows a video when a quarter of the timepoints are missing", () => {
    const verdict = judgeMissing(firstTimepoints(20), new Set([1, 2, 3, 4, 5]));

    expect(verdict.refusal).toBeNull();
    expect(verdict.present).toHaveLength(15);
    expect(verdict.missing).toEqual([1, 2, 3, 4, 5]);
  });

  it("refuses a video when more than a quarter are missing", () => {
    const verdict = judgeMissing(firstTimepoints(20), new Set([1, 2, 3, 4, 5, 6]));

    expect(verdict.refusal).toBe("too-many-missing");
  });

  it("refuses one missing out of three, which is more than a quarter", () => {
    expect(judgeMissing([0, 1, 2], new Set([1])).refusal).toBe("too-many-missing");
  });

  it("refuses a single timepoint, or none, as too few frames", () => {
    expect(judgeMissing([7], new Set()).refusal).toBe("too-few-frames");
    expect(judgeMissing([], new Set()).refusal).toBe("too-few-frames");
  });

  it("gives too few frames as the reason when both limits are passed", () => {
    expect(judgeMissing(firstTimepoints(20), new Set(firstTimepoints(19))).refusal).toBe("too-few-frames");
  });

  it("counts only the chosen timepoints", () => {
    expect(judgeMissing([0, 5, 10, 15, 20], new Set([3, 5, 7]))).toEqual({
      present: [0, 10, 15, 20],
      missing: [5],
      refusal: null,
    });
  });
});
