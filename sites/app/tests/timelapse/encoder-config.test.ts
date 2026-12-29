import { afterEach, describe, expect, it, vi } from "vitest";

import { avcCodec, canEncode, encoderConfig, videoBitrate } from "../../src/timelapse/encoder-config";

describe("avcCodec", () => {
  it.each([
    [1024, 1024, 5, "avc1.640028"],
    [2048, 2048, 5, "avc1.640032"],
    [4096, 2304, 5, "avc1.640033"],
  ])("fits a %i x %i video at %i frames/s", (width, height, fps, codec) => {
    expect(avcCodec({ width, height, fps, bitrate: 1_000_000 })).toBe(codec);
  });

  it("takes a higher level when the speed needs one", () => {
    // 6400 blocks fit a level 4.0 frame, but 40 of them a second are over its 245760.
    const video = { width: 1280, height: 1280, bitrate: 1_000_000 };
    expect(avcCodec({ ...video, fps: 30 })).toBe("avc1.640028");
    expect(avcCodec({ ...video, fps: 40 })).toBe("avc1.640032");
  });

  it("takes a higher level when the bitrate needs one", () => {
    const video = { width: 1024, height: 1024, fps: 30 };
    expect(avcCodec({ ...video, bitrate: 25_000_000 })).toBe("avc1.640028");
    expect(avcCodec({ ...video, bitrate: 25_000_001 })).toBe("avc1.640032");
  });
});

describe("encoderConfig", () => {
  it("aims for 0.8 bits per pixel, and asks for the record an MP4 file needs", () => {
    const bitrate = videoBitrate(1000, 800, 5);
    expect(bitrate).toBe(3_200_000);
    expect(encoderConfig({ width: 1000, height: 800, fps: 5, bitrate })).toMatchObject({
      width: 1000,
      height: 800,
      framerate: 5,
      bitrate: 3_200_000,
      bitrateMode: "variable",
      avc: { format: "avc" },
    });
  });
});

describe("canEncode", () => {
  const video = { width: 1000, height: 800, fps: 5, bitrate: 3_200_000 };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([true, false])("gives the browser's own answer, %s", async (supported) => {
    const isConfigSupported = vi.fn(async () => ({ supported }));
    vi.stubGlobal("VideoEncoder", { isConfigSupported });

    expect(await canEncode(video)).toBe(supported);
    expect(isConfigSupported).toHaveBeenCalledWith(encoderConfig(video));
  });

  it("is false in a browser with no video encoder", async () => {
    vi.stubGlobal("VideoEncoder", undefined);

    expect(await canEncode(video)).toBe(false);
  });
});
