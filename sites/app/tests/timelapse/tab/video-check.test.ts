import { describe, expect, it } from "vitest";

import { checkVideo } from "../../../src/timelapse/tab/video-check";

const EXPECTED = { width: 1330, height: 1150, frames: 24, fps: 5 };
const PLAYED = { width: 1330, height: 1150, duration: 4.8 };

describe("checkVideo", () => {
  it("finds nothing wrong with a video that is as it was made", () => {
    expect(checkVideo(EXPECTED, PLAYED)).toBeNull();
  });

  it("lets the length be off by less than a frame", () => {
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: 4.9 })).toBeNull();
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: 4.7 })).toBeNull();
  });

  it("notices another size, such as the padded one the encoder works in", () => {
    expect(checkVideo(EXPECTED, { ...PLAYED, width: 1344 })).toMatch("1344 x 1150");
    expect(checkVideo(EXPECTED, { ...PLAYED, height: 1152 })).toMatch("1330 x 1152");
  });

  it("notices a missing or an extra frame, and a length that is not known", () => {
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: 4.6 })).toMatch("4.6 s instead of 4.8 s");
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: 5 })).toMatch("5.0 s instead of 4.8 s");
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: Number.NaN })).not.toBeNull();
    expect(checkVideo(EXPECTED, { ...PLAYED, duration: Number.POSITIVE_INFINITY })).not.toBeNull();
  });
});
