/**
 * The quality every frame is encoded at, as H.264's quantizer. 0 is the best and 51 the worst. A lower
 * one makes larger files.
 */
export const QUANTIZER = 14;

/**
 * How many bits the video may spend on each pixel of each frame, where the browser can't encode at a
 * fixed quality.
 */
export const BITS_PER_PIXEL = 1.6;

/** H.264 levels, smallest first, with the most 16 x 16 blocks each allows per frame and per second, and
 * the most bits per second in High profile.
 */
const H264_LEVELS: ReadonlyArray<{ id: string; perFrame: number; perSecond: number; maxBitrate: number }> = [
  { id: "1f", perFrame: 3600, perSecond: 108000, maxBitrate: 17_500_000 },
  { id: "28", perFrame: 8192, perSecond: 245760, maxBitrate: 25_000_000 },
  { id: "32", perFrame: 22080, perSecond: 589824, maxBitrate: 168_750_000 },
  { id: "33", perFrame: 36864, perSecond: 983040, maxBitrate: 300_000_000 },
  { id: "34", perFrame: 36864, perSecond: 2073600, maxBitrate: 300_000_000 },
];

/** The video as the encoder needs to know it. */
export interface VideoSettings {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}

/** The codec's name for H.264, High profile, at the smallest level the size, speed and bitrate fit in. */
export function avcCodec({ width, height, fps, bitrate }: VideoSettings): string {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level =
    H264_LEVELS.find(
      ({ perFrame, perSecond, maxBitrate }) => blocks <= perFrame && blocks * fps <= perSecond && bitrate <= maxBitrate,
    ) ?? H264_LEVELS[H264_LEVELS.length - 1];

  return `avc1.6400${level.id}`;
}

/** The bits per second a video of this size and speed aims for. */
export function videoBitrate(width: number, height: number, fps: number): number {
  return Math.round(width * height * fps * BITS_PER_PIXEL);
}

/** How the encoder spends its bits. At a fixed quality, `QUANTIZER`, or by aiming for the bitrate. */
export type EncoderMode = "quantizer" | "variable";

/** The settings for the browser's `VideoEncoder`. `avc` makes it give the record an MP4 file needs. The
 * bitrate is there in both modes, as a browser may take a fixed quality and still aim for a bitrate.
 */
export function encoderConfig(settings: VideoSettings, bitrateMode: EncoderMode): VideoEncoderConfig {
  const { width, height, fps, bitrate } = settings;

  return {
    codec: avcCodec(settings),
    width,
    height,
    framerate: fps,
    bitrate,
    bitrateMode,
    hardwareAcceleration: "no-preference",
    latencyMode: "quality",
    avc: { format: "avc" },
  };
}

/**
 * The settings this browser says it can encode such a video with, or null when there are none. A fixed
 * quality comes first, as some encoders stop far below the bitrate they are given. Not every computer
 * has an encoder that takes one.
 */
export async function supportedConfig(
  settings: VideoSettings,
  modes: ReadonlyArray<EncoderMode> = ["quantizer", "variable"],
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined") {
    return null;
  }
  for (const mode of modes) {
    const config = encoderConfig(settings, mode);
    // The browser rejects settings it finds invalid, such as a mode it does not know.
    const answer = await VideoEncoder.isConfigSupported(config).catch(() => null);
    if (answer?.supported) {
      return config;
    }
  }

  return null;
}

/** Whether this browser can encode such a video. */
export async function canEncode(settings: VideoSettings): Promise<boolean> {
  return (await supportedConfig(settings)) !== null;
}
