import { describe, expect, it } from "vitest";

import { RefusedError } from "../../../src/timelapse/run-job";
import { failureMessage, formatBytes } from "../../../src/timelapse/tab/messages";

describe("failureMessage", () => {
  it("offers only another area when too many timepoints are missing", () => {
    const message = failureMessage(new RefusedError("too-many-missing"));

    expect(message).toMatch("More than 25%");
    expect(message).toMatch("Try another area");
    expect(message).not.toMatch("Choose more");
  });

  it("offers more timepoints when too few have an image", () => {
    expect(failureMessage(new RefusedError("too-few-frames"))).toMatch("Choose more timepoints");
  });

  it("passes on any other error", () => {
    expect(failureMessage(new Error("Unexpected response status 403"))).toMatch("status 403");
  });
});

describe("formatBytes", () => {
  it.each([
    [200, "1 KB"],
    [640_400, "640 KB"],
    [3_140_000, "3.1 MB"],
  ])("writes %i bytes as %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
