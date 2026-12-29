import { afterEach, describe, expect, it, vi } from "vitest";

import { avcCodec, canEncode, encoderConfig, supportedConfig, videoBitrate } from "../../src/timelapse/encoder-config";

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
  it("aims for 1.6 bits per pixel, and asks for the record an MP4 file needs", () => {
    const bitrate = videoBitrate(1000, 800, 5);
    expect(bitrate).toBe(6_400_000);
    expect(encoderConfig({ width: 1000, height: 800, fps: 5, bitrate }, "variable")).toMatchObject({
      width: 1000,
      height: 800,
      framerate: 5,
      bitrate: 6_400_000,
      bitrateMode: "variable",
      avc: { format: "avc" },
    });
  });
});

describe("supportedConfig", () => {
  const video = { width: 1000, height: 800, fps: 5, bitrate: 6_400_000 };

  /** A browser that takes these modes. It rejects a mode it does not know, as browsers do. */
  function stubEncoder(takes: ReadonlyArray<string>, unknown?: string): void {
    vi.stubGlobal("VideoEncoder", {
      isConfigSupported: async ({ bitrateMode }: VideoEncoderConfig) => {
        if (bitrateMode === unknown) {
          throw new TypeError(`${bitrateMode} is not a valid mode`);
        }
        return { supported: takes.includes(bitrateMode ?? "") };
      },
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("encodes at a fixed quality where the browser can", async () => {
    stubEncoder(["quantizer", "variable"]);

    expect(await supportedConfig(video)).toEqual(encoderConfig(video, "quantizer"));
  });

  it("aims for a bitrate where it can't, or does not know the mode", async () => {
    stubEncoder(["variable"]);
    expect(await supportedConfig(video)).toEqual(encoderConfig(video, "variable"));

    stubEncoder(["variable"], "quantizer");
    expect(await supportedConfig(video)).toEqual(encoderConfig(video, "variable"));
    expect(await canEncode(video)).toBe(true);
  });

  it("finds nothing when the browser takes neither, or has no video encoder", async () => {
    stubEncoder([]);
    expect(await supportedConfig(video)).toBeNull();
    expect(await canEncode(video)).toBe(false);

    vi.stubGlobal("VideoEncoder", undefined);
    expect(await supportedConfig(video)).toBeNull();
    expect(await canEncode(video)).toBe(false);
  });
});
