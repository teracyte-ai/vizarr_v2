import { describe, expect, it } from "vitest";

import { timeLeft } from "../../../src/timelapse/tab/time-left";

describe("timeLeft", () => {
  it.each([
    [6, 24, 12, "About 40 seconds left"],
    [23, 24, 60, "About 10 seconds left"],
    [2, 24, 5.5, "About 1 minute left"],
    [4, 100, 14, "About 6 minutes left"],
  ])("goes by the pace so far: %i of %i in %d seconds", (done, total, seconds, text) => {
    expect(timeLeft({ done, total }, seconds)).toBe(text);
  });

  it("goes from seconds to minutes without saying 60 seconds", () => {
    expect(timeLeft({ done: 2, total: 4 }, 50)).toBe("About 50 seconds left");
    expect(timeLeft({ done: 2, total: 4 }, 51)).toBe("About 1 minute left");
  });

  it("waits for two timepoints, as the first two are read together", () => {
    expect(timeLeft({ done: 0, total: 24 }, 0)).toBe("Working out the time left...");
    expect(timeLeft({ done: 1, total: 24 }, 5)).toBe("Working out the time left...");
  });

  it("says that the video is being finished once every timepoint is done", () => {
    expect(timeLeft({ done: 24, total: 24 }, 90)).toBe("Finishing...");
    expect(timeLeft({ done: 2, total: 2 }, 7)).toBe("Finishing...");
  });
});
