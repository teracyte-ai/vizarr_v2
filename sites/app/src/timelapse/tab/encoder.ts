import { QUANTIZER, type VideoSettings, supportedConfig } from "../encoder-config";
import { type Mp4Sample, writeMp4 } from "../mp4";
import type { FrameSink } from "../run-job";

/** Frames the encoder may have waiting. More only takes memory. */
const MAX_QUEUED = 2;

/** How often a key frame comes, in seconds. A player can only seek to those. */
const KEY_FRAME_SECONDS = 2;

/** A copy of the bytes, as the encoder may reuse its own. */
function copyBytes(source: AllowSharedBufferSource): Uint8Array {
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice()
    : new Uint8Array(source).slice();
}

/** What the encoder is told with each frame. At a fixed quality, that is where it gets it. */
function encodeOptions(config: VideoEncoderConfig, keyFrame: boolean): VideoEncoderEncodeOptions {
  return config.bitrateMode === "quantizer" ? { keyFrame, avc: { quantizer: QUANTIZER } } : { keyFrame };
}

/** Whether a black frame of the video's size really gets encoded. */
async function encodesOneFrame(config: VideoEncoderConfig): Promise<boolean> {
  const { width, height } = config;
  let encoded = false;
  const encoder = new VideoEncoder({
    output: () => {
      encoded = true;
    },
    // It also makes the flush below fail, which is where it is dealt with.
    error: () => {},
  });

  try {
    encoder.configure(config);
    const frame = new VideoFrame(new Uint8ClampedArray(width * height * 4), {
      format: "RGBA",
      codedWidth: width,
      codedHeight: height,
      timestamp: 0,
    });
    encoder.encode(frame, encodeOptions(config, true));
    frame.close();
    await encoder.flush();

    return encoded;
  } catch {
    return false;
  } finally {
    if (encoder.state !== "closed") {
      encoder.close();
    }
  }
}

/**
 * The settings to encode with, or null when there are none. The browser only looks up whether the
 * computer's encoder takes a fixed quality, and has no other one to turn to when that fails. So it is
 * tried first, before anything is read. Aiming for a bitrate, the browser can turn to its own encoder.
 */
async function workingConfig(settings: VideoSettings): Promise<VideoEncoderConfig | null> {
  const config = await supportedConfig(settings);
  if (config?.bitrateMode !== "quantizer" || (await encodesOneFrame(config))) {
    return config;
  }

  return supportedConfig(settings, ["variable"]);
}

/** Encodes frames with the browser's H.264 encoder and packs them into an MP4 file, in memory. */
export async function createMp4Sink(settings: VideoSettings): Promise<FrameSink> {
  const { width, height, fps } = settings;
  const config = await workingConfig(settings);
  if (!config) {
    throw new Error(`This browser can't make an H.264 video of ${width} x ${height} pixels.`);
  }

  const samples: Mp4Sample[] = [];
  let description: Uint8Array | undefined;
  let colorSpace: VideoColorSpaceInit | undefined;
  let added = 0;

  // Rejects when the encoder fails, which it reports only here. Waiting on the encoder races with
  // this, as one that has failed never gets to the frames still queued.
  const { promise: failure, reject: fail } = Promise.withResolvers<never>();
  failure.catch(() => {});

  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === "key", timestamp: chunk.timestamp });
      const decoder = metadata?.decoderConfig;
      if (decoder?.description && !description) {
        description = copyBytes(decoder.description);
        colorSpace = decoder.colorSpace;
      }
    },
    error: fail,
  });

  encoder.configure(config);

  return {
    add: async (rgba, index) => {
      // Waits for the encoder itself, not for a timer, as browsers slow timers down in hidden tabs.
      while (encoder.state === "configured" && encoder.encodeQueueSize >= MAX_QUEUED) {
        const dequeued = new Promise<void>((resolve) => {
          encoder.addEventListener("dequeue", () => resolve(), { once: true });
        });
        await Promise.race([dequeued, failure]);
      }
      if (encoder.state !== "configured") {
        // Closed by a failure, whose error is the one to report.
        await failure;
      }
      const frame = new VideoFrame(rgba, {
        format: "RGBA",
        codedWidth: width,
        codedHeight: height,
        timestamp: Math.round((index * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      });
      encoder.encode(frame, encodeOptions(config, index % (KEY_FRAME_SECONDS * fps) === 0));
      frame.close();
      added += 1;
    },
    finish: async () => {
      // A failed encoder refuses to flush. Its own error says why, so that is the one to report.
      await encoder.flush().catch(() => failure);
      encoder.close();
      if (samples.length !== added) {
        throw new Error(`The encoder returned ${samples.length} of ${added} frames`);
      }

      return writeMp4({ width, height, fps, description: description ?? new Uint8Array(), colorSpace }, samples);
    },
    cancel: () => {
      if (encoder.state !== "closed") {
        encoder.close();
      }
      // Anything still waiting on the encoder is let go. After a failure this changes nothing.
      fail(new Error("The encoder was stopped"));
    },
  };
}
