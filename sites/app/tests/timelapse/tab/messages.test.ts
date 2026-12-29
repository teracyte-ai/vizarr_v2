import { describe, expect, it } from "vitest";

import { RefusedError } from "../../../src/timelapse/run-job";
import { ReadError } from "../../../src/timelapse/stores";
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

  it("says what to do when access to the image was refused", () => {
    expect(failureMessage(new ReadError(new Error("Unexpected response status 403 Forbidden")))).toBe(
      "Access to this image has expired or was refused. Open the image again. Then start a new video.",
    );
  });

  it("says what to do when the image could not be reached", () => {
    expect(failureMessage(new ReadError(new TypeError("Failed to fetch")))).toBe(
      "The image could not be reached. Check your connection. Then start a new video.",
    );
  });

  it("passes on any other error", () => {
    expect(failureMessage(new Error("The encoder was stopped"))).toMatch("The encoder was stopped");
    expect(failureMessage(new ReadError(new Error("Unexpected response status 500")))).toMatch("status 500");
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
