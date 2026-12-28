import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type EncoderMode, QUANTIZER } from "../../../src/timelapse/encoder-config";
import { createMp4Sink } from "../../../src/timelapse/tab/encoder";

const VIDEO = { width: 16, height: 16, fps: 5, bitrate: 1000 };
const FRAME = new Uint8ClampedArray(16 * 16 * 4);

/** The modes the browser says it takes, and those whose encoder then fails. */
let takes: EncoderMode[];
let fails: EncoderMode[];
let encoders: FakeEncoder[];

/** As much of the browser's `VideoEncoder` as the sink uses. */
class FakeEncoder {
  static isConfigSupported = async ({ bitrateMode }: VideoEncoderConfig): Promise<VideoEncoderSupport> => ({
    supported: takes.some((mode) => mode === bitrateMode),
  });

  state = "unconfigured";
  encodeQueueSize = 0;
  mode: string | undefined;
  readonly options: Array<VideoEncoderEncodeOptions | undefined> = [];

  constructor(private readonly init: VideoEncoderInit) {
    encoders.push(this);
  }

  configure({ bitrateMode }: VideoEncoderConfig): void {
    this.state = "configured";
    this.mode = bitrateMode;
  }

  encode(_frame: VideoFrame, options?: VideoEncoderEncodeOptions): void {
    this.options.push(options);
    if (fails.some((mode) => mode === this.mode)) {
      this.state = "closed";
      this.init.error(new DOMException("The encoder failed"));
      return;
    }
    this.init.output({ byteLength: 1, type: "key", timestamp: 0, copyTo: () => {} } as unknown as EncodedVideoChunk);
  }

  async flush(): Promise<void> {
    if (this.state !== "configured") {
      throw new DOMException("The encoder is closed");
    }
  }

  close(): void {
    this.state = "closed";
  }
}

beforeEach(() => {
  takes = ["quantizer", "variable"];
  fails = [];
  encoders = [];
  vi.stubGlobal("VideoEncoder", FakeEncoder);
  vi.stubGlobal(
    "VideoFrame",
    class {
      close(): void {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createMp4Sink", () => {
  it("tries a fixed quality on a frame of its own, then gives the quality with every frame", async () => {
    const sink = await createMp4Sink(VIDEO);
    await sink.add(FRAME, 0);
    await sink.add(FRAME, 1);

    const [tried, used] = encoders;
    expect(encoders).toHaveLength(2);
    expect(tried.state).toBe("closed");
    expect(used.mode).toBe("quantizer");
    expect(used.options).toEqual([
      { keyFrame: true, avc: { quantizer: QUANTIZER } },
      { keyFrame: false, avc: { quantizer: QUANTIZER } },
    ]);
  });

  it("aims for a bitrate when the encoder fails at a fixed quality, though the browser said it could", async () => {
    fails = ["quantizer"];
    const sink = await createMp4Sink(VIDEO);
    await sink.add(FRAME, 0);

    const used = encoders[encoders.length - 1];
    expect(used.mode).toBe("variable");
    expect(used.options).toEqual([{ keyFrame: true }]);
  });

  it("aims for a bitrate at once when the browser takes nothing else", async () => {
    takes = ["variable"];
    await createMp4Sink(VIDEO);

    expect(encoders.map(({ mode }) => mode)).toEqual(["variable"]);
  });

  it("says so when there is nothing left to encode with", async () => {
    takes = ["quantizer"];
    fails = ["quantizer"];

    await expect(createMp4Sink(VIDEO)).rejects.toThrow("can't make an H.264 video of 16 x 16 pixels");
  });
});
