/**
 * An MP4 file from H.264 frames the browser's `VideoEncoder` made: One video track, written in
 * memory, with its index (`moov`) before the frames (`mdat`) so a player can start before the
 * whole file has arrived. Layout and field order follow ISO/IEC 14496-12 (the file format) and
 * 14496-15 (H.264 in MP4).
 */

/** What the file says about the video as a whole. */
export interface Mp4Track {
  /** The size to show, in pixels. Both even, as the encoder was configured. */
  width: number;
  height: number;
  /** Frames per second. Every frame lasts 1/fps. */
  fps: number;
  /**
   * The encoder's `decoderConfig.description`: An `avcC` record, which the encoder gives only
   * when configured with `avc: { format: "avc" }`.
   */
  description: Uint8Array;
  /** The encoder's `decoderConfig.colorSpace`, written into the file's color tag. */
  colorSpace?: VideoColorSpaceInit;
}

/** One encoded frame, in the order the encoder gave it. */
export interface Mp4Sample {
  data: Uint8Array;
  /** True for a key frame, which a player can start from. */
  key: boolean;
  /** In microseconds, as on `EncodedVideoChunk`. Only checked for order. */
  timestamp: number;
}

/** Units per second of the file's clock. 1, 2, 5, 10, 15, and 30 frames/s all divide it. */
export const TIMESCALE = 90000;

/** The largest file a 32-bit offset can point into. */
const MAX_FILE_BYTES = 0xffffffff;

// H.273 code points for the color tag. A value the encoder reports that is not listed here is
// written as 2, "unspecified", so the tag never claims more than the encoder said.
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRANSFER: Record<string, number> = {
  bt709: 1,
  smpte170m: 6,
  linear: 8,
  "iec61966-2-1": 13,
  pq: 16,
  hlg: 18,
};
const MATRIX: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 };
const UNSPECIFIED = 2;

/** The identity transform, as nine 16.16 and 2.30 fixed-point numbers. */
const UNITY_MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000];

function u8(value: number): Uint8Array {
  return Uint8Array.of(value);
}

function u16(value: number): Uint8Array {
  return Uint8Array.of(value >>> 8, value & 0xff);
}

function u32(value: number): Uint8Array {
  return Uint8Array.of(value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

function u32s(values: ReadonlyArray<number>): Uint8Array {
  return concat(values.map(u32));
}

function zeros(length: number): Uint8Array {
  return new Uint8Array(length);
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function concat(parts: ReadonlyArray<Uint8Array>): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
}

/** A box: Its size, its four-letter type, then its contents. */
function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);

  return concat([u32(8 + body.length), ascii(type), body]);
}

/** A box whose contents start with a version byte and 24 bits of flags. */
function fullBox(type: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array {
  return box(type, u8(version), Uint8Array.of(flags >>> 16, (flags >>> 8) & 0xff, flags & 0xff), ...parts);
}

/** The `colr` tag, from what the encoder reported, or "unspecified" where it said nothing. */
function colorBox(colorSpace: VideoColorSpaceInit | undefined): Uint8Array {
  const code = (table: Record<string, number>, name: string | null | undefined): number =>
    (name ? table[name] : undefined) ?? UNSPECIFIED;

  return box(
    "colr",
    ascii("nclx"),
    u16(code(PRIMARIES, colorSpace?.primaries)),
    u16(code(TRANSFER, colorSpace?.transfer)),
    u16(code(MATRIX, colorSpace?.matrix)),
    // The full-range flag is the top bit. The other seven are reserved.
    u8(colorSpace?.fullRange ? 0x80 : 0),
  );
}

function sampleEntry(track: Mp4Track): Uint8Array {
  return box(
    "avc1",
    zeros(6), // reserved
    u16(1), // data_reference_index: The one entry in `dref`
    zeros(16), // pre_defined and reserved
    u16(track.width),
    u16(track.height),
    u32(0x00480000), // 72 dpi across
    u32(0x00480000), // and down
    zeros(4), // reserved
    u16(1), // frames per sample
    zeros(32), // compressor name, empty
    u16(0x0018), // depth: color, no alpha
    u16(0xffff), // pre_defined, -1
    box("avcC", track.description),
    colorBox(track.colorSpace),
    box("pasp", u32(1), u32(1)), // square pixels
  );
}

/** Runs of equal sample durations, as `stts` lists them. All equal here, so one run. */
function timeToSample(count: number, delta: number): Uint8Array {
  return fullBox("stts", 0, 0, u32(1), u32(count), u32(delta));
}

function sampleTable(track: Mp4Track, samples: ReadonlyArray<Mp4Sample>, offsets: number[], delta: number): Uint8Array {
  const keys = samples.flatMap((sample, index) => (sample.key ? [index + 1] : []));

  return box(
    "stbl",
    fullBox("stsd", 0, 0, u32(1), sampleEntry(track)),
    timeToSample(samples.length, delta),
    fullBox("stss", 0, 0, u32(keys.length), u32s(keys)),
    // One sample in each chunk, for every chunk from the first (chunks count from 1).
    fullBox("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1)),
    fullBox("stsz", 0, 0, u32(0), u32(samples.length), u32s(samples.map((sample) => sample.data.length))),
    fullBox("stco", 0, 0, u32(offsets.length), u32s(offsets)),
  );
}

function movie(track: Mp4Track, samples: ReadonlyArray<Mp4Sample>, offsets: number[]): Uint8Array {
  const delta = TIMESCALE / track.fps;
  const duration = delta * samples.length;
  const matrix = u32s(UNITY_MATRIX);

  return box(
    "moov",
    fullBox(
      "mvhd",
      0,
      0,
      zeros(8), // creation and modification times
      u32(TIMESCALE),
      u32(duration),
      u32(0x00010000), // rate 1.0
      u16(0x0100), // volume 1.0
      zeros(10), // reserved
      matrix,
      zeros(24), // pre_defined
      u32(2), // next track ID
    ),
    box(
      "trak",
      fullBox(
        "tkhd",
        0,
        0x000003, // enabled, in the movie
        zeros(8), // creation and modification times
        u32(1), // track ID
        zeros(4), // reserved
        u32(duration),
        zeros(8), // reserved
        zeros(8), // layer, alternate group, volume, reserved
        matrix,
        // The display size, 16.16 fixed point.
        u32(track.width * 0x10000),
        u32(track.height * 0x10000),
      ),
      box(
        "mdia",
        fullBox(
          "mdhd",
          0,
          0,
          zeros(8), // creation and modification times
          u32(TIMESCALE),
          u32(duration),
          u16(0x55c4), // language "und", packed 5 bits a letter
          zeros(2), // pre_defined
        ),
        fullBox("hdlr", 0, 0, zeros(4), ascii("vide"), zeros(12), ascii("VideoHandler\0")),
        box(
          "minf",
          fullBox("vmhd", 0, 1, zeros(8)),
          box("dinf", fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1))),
          sampleTable(track, samples, offsets, delta),
        ),
      ),
    ),
  );
}

function check(track: Mp4Track, samples: ReadonlyArray<Mp4Sample>): void {
  for (const [name, side] of [
    ["width", track.width],
    ["height", track.height],
  ] as const) {
    if (!Number.isInteger(side) || side <= 0 || side % 2 !== 0 || side > 0xffff) {
      throw new RangeError(`The video's ${name} must be a positive even number of pixels, not ${side}.`);
    }
  }
  if (!Number.isInteger(track.fps) || track.fps <= 0 || TIMESCALE % track.fps !== 0) {
    throw new RangeError(`${track.fps} frames/s does not divide the file's clock of ${TIMESCALE}.`);
  }
  if (track.description.length === 0) {
    throw new Error('The encoder gave no avcC description. Configure it with avc: { format: "avc" }.');
  }
  if (samples.length === 0) {
    throw new Error("A video needs at least one frame.");
  }
  if (!samples[0].key) {
    throw new Error("The first frame must be a key frame.");
  }
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index].timestamp <= samples[index - 1].timestamp) {
      // Frames out of order means B-frames, which this file has no table for.
      throw new Error(`Frame ${index} does not come after frame ${index - 1}. B-frames are not supported.`);
    }
  }
  if ((TIMESCALE / track.fps) * samples.length > 0xffffffff) {
    throw new RangeError("The video is too long for the file's 32-bit duration.");
  }
}

/** The whole `.mp4` file. Throws, writing nothing, when the frames break one of its rules. */
export function writeMp4(track: Mp4Track, samples: ReadonlyArray<Mp4Sample>): Uint8Array {
  check(track, samples);

  const head = box("ftyp", ascii("isom"), u32(0x200), ascii("isom"), ascii("iso2"), ascii("avc1"), ascii("mp41"));
  const payload = samples.reduce((sum, sample) => sum + sample.data.length, 0);
  // The index's size does not depend on the offsets' values, so it is built once with
  // placeholders to learn where the frames will start.
  const moovSize = movie(
    track,
    samples,
    samples.map(() => 0),
  ).length;
  const mdatHeader = 8;
  const total = head.length + moovSize + mdatHeader + payload;
  if (total > MAX_FILE_BYTES) {
    throw new RangeError(`The video would be ${total} bytes, over the 4 GB an MP4 with 32-bit offsets can hold.`);
  }

  const offsets: number[] = [];
  let offset = head.length + moovSize + mdatHeader;
  for (const sample of samples) {
    offsets.push(offset);
    offset += sample.data.length;
  }

  const out = new Uint8Array(total);
  out.set(head, 0);
  out.set(movie(track, samples, offsets), head.length);
  out.set(concat([u32(mdatHeader + payload), ascii("mdat")]), head.length + moovSize);
  for (const [index, sample] of samples.entries()) {
    out.set(sample.data, offsets[index]);
  }

  return out;
}
