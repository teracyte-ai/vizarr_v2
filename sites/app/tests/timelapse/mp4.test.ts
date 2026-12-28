import { describe, expect, it } from "vitest";

import { type Mp4Sample, type Mp4Track, writeMp4 } from "../../src/timelapse/mp4";

// The expected values below are worked out by hand from ISO/IEC 14496-12 and 14496-15, not
// from the muxer's code, so that a misreading of the spec in one is not repeated in the other.

interface Found {
  /** Where the box starts in the file. */
  start: number;
  /** Its contents, after the 8-byte header. */
  payload: Uint8Array;
}

/**
 * How many bytes of a box's contents come before its child boxes. Only the containers the file
 * uses are listed: `stsd` and `dref` have a version, flags and an entry count, and `avc1` has
 * the 78 bytes of a visual sample entry.
 */
const CHILDREN_AT: Record<string, number> = {
  moov: 0,
  trak: 0,
  mdia: 0,
  minf: 0,
  dinf: 0,
  stbl: 0,
  stsd: 8,
  dref: 8,
  avc1: 78,
};

function readU32(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);
}

function typeAt(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at + 4, at + 8));
}

/** The boxes in `bytes` from `from` to its end, in order. `base` is where `bytes` starts in the file. */
function boxes(bytes: Uint8Array, from: number, base: number): Array<Found & { type: string }> {
  const found: Array<Found & { type: string }> = [];
  let at = from;
  while (at < bytes.length) {
    const size = readU32(bytes, at);
    expect(size).toBeGreaterThanOrEqual(8);
    found.push({ type: typeAt(bytes, at), start: base + at, payload: bytes.subarray(at + 8, at + size) });
    at += size;
  }
  expect(at).toBe(bytes.length);

  return found;
}

/** The box at a path such as "moov/trak/tkhd". Fails the test when it is not there exactly once. */
function find(file: Uint8Array, path: string): Found {
  let scope: Found = { start: -8, payload: file };
  let skip = 0;
  for (const type of path.split("/")) {
    const matches = boxes(scope.payload, skip, scope.start + 8).filter((each) => each.type === type);
    expect(matches, `${path}: ${type}`).toHaveLength(1);
    scope = matches[0];
    skip = CHILDREN_AT[type] ?? 0;
  }

  return scope;
}

function u32List(payload: Uint8Array, from: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => readU32(payload, from + 4 * index));
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(" ");
}

const DESCRIPTION = Uint8Array.of(0x01, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x28, 0x01, 0x00);

function track(overrides: Partial<Mp4Track> = {}): Mp4Track {
  return {
    width: 1330,
    height: 1150,
    fps: 5,
    description: DESCRIPTION,
    colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: true },
    ...overrides,
  };
}

/** `count` frames of different sizes, each filled with its own index, a key frame every `keyEvery`. */
function samples(count: number, keyEvery = 10): Mp4Sample[] {
  return Array.from({ length: count }, (_, index) => ({
    data: new Uint8Array(100 + index * 7).fill(index),
    key: index % keyEvery === 0,
    timestamp: index * 200_000,
  }));
}

describe("writeMp4", () => {
  const frames = samples(24);
  const file = writeMp4(track(), frames);

  it("puts the index before the frames, and the boxes fill the file", () => {
    const top = boxes(file, 0, 0).map((each) => each.type);

    expect(top).toEqual(["ftyp", "moov", "mdat"]);
  });

  it("writes the display size as 16.16 fixed point in the track header", () => {
    const tkhd = find(file, "moov/trak/tkhd").payload;

    // version and flags 4, times 8, track ID 4, reserved 4, duration 4, reserved 8,
    // layer, group, volume, reserved 8, matrix 36: the width starts at byte 76.
    expect(hex(tkhd.subarray(0, 4))).toBe("00 00 00 03");
    expect(hex(tkhd.subarray(76, 80))).toBe("05 32 00 00");
    expect(hex(tkhd.subarray(80, 84))).toBe("04 7e 00 00");
  });

  it("writes the size in pixels in the sample entry", () => {
    const avc1 = find(file, "moov/trak/mdia/minf/stbl/stsd/avc1").payload;

    // reserved 6, data reference index 2, pre-defined and reserved 16: width at 24.
    expect(hex(avc1.subarray(6, 8))).toBe("00 01");
    expect(hex(avc1.subarray(24, 28))).toBe("05 32 04 7e");
  });

  it("keeps the encoder's avcC description unchanged", () => {
    expect(find(file, "moov/trak/mdia/minf/stbl/stsd/avc1/avcC").payload).toEqual(DESCRIPTION);
  });

  it("tags BT.709 colors with the range the encoder reported", () => {
    const full = find(file, "moov/trak/mdia/minf/stbl/stsd/avc1/colr").payload;
    expect(hex(full)).toBe("6e 63 6c 78 00 01 00 01 00 01 80");

    const limited = writeMp4(
      track({ colorSpace: { primaries: "bt709", transfer: "iec61966-2-1", matrix: "bt709", fullRange: false } }),
      frames,
    );
    expect(hex(find(limited, "moov/trak/mdia/minf/stbl/stsd/avc1/colr").payload)).toBe(
      "6e 63 6c 78 00 01 00 0d 00 01 00",
    );
  });

  it("tags colors as unspecified when the encoder reported none", () => {
    const untagged = writeMp4(track({ colorSpace: undefined }), frames);

    expect(hex(find(untagged, "moov/trak/mdia/minf/stbl/stsd/avc1/colr").payload)).toBe(
      "6e 63 6c 78 00 02 00 02 00 02 00",
    );
  });

  it("is a video track", () => {
    expect(hex(find(file, "moov/trak/mdia/hdlr").payload.subarray(8, 12))).toBe("76 69 64 65");
  });

  it("numbers chunks from 1, one frame in each", () => {
    const stsc = find(file, "moov/trak/mdia/minf/stbl/stsc").payload;

    // entry count 1, first chunk 1, samples per chunk 1, description 1
    expect(u32List(stsc, 4, 4)).toEqual([1, 1, 1, 1]);
  });

  it("points each chunk offset at its frame's bytes, the first at the start of mdat's data", () => {
    const stsz = find(file, "moov/trak/mdia/minf/stbl/stsz").payload;
    const stco = find(file, "moov/trak/mdia/minf/stbl/stco").payload;
    const mdat = find(file, "mdat");

    expect(readU32(stsz, 4)).toBe(0);
    expect(readU32(stsz, 8)).toBe(24);
    expect(readU32(stco, 4)).toBe(24);
    const sizes = u32List(stsz, 12, 24);
    const offsets = u32List(stco, 8, 24);
    expect(offsets[0]).toBe(mdat.start + 8);
    for (const [index, frame] of frames.entries()) {
      expect(sizes[index]).toBe(frame.data.length);
      expect(file.subarray(offsets[index], offsets[index] + sizes[index])).toEqual(frame.data);
    }
  });

  it("lists key frames by their 1-based numbers", () => {
    const stss = find(file, "moov/trak/mdia/minf/stbl/stss").payload;

    // Key frames at indexes 0, 10 and 20.
    expect(u32List(stss, 4, 4)).toEqual([3, 1, 11, 21]);
  });

  it("lasts frames / fps seconds, on a 90000 clock, in every header", () => {
    const stts = find(file, "moov/trak/mdia/minf/stbl/stts").payload;
    const mdhd = find(file, "moov/trak/mdia/mdhd").payload;
    const mvhd = find(file, "moov/mvhd").payload;
    const tkhd = find(file, "moov/trak/tkhd").payload;

    // 24 frames at 5 frames/s is 4.8 s: 432000 ticks of 1/90000 s, 18000 per frame.
    expect(u32List(stts, 4, 3)).toEqual([1, 24, 18000]);
    expect(hex(mdhd.subarray(12, 20))).toBe("00 01 5f 90 00 06 97 80");
    expect(hex(mvhd.subarray(12, 20))).toBe("00 01 5f 90 00 06 97 80");
    expect(readU32(tkhd, 20)).toBe(432000);
    // Language "und".
    expect(hex(mdhd.subarray(20, 22))).toBe("55 c4");
  });

  it("refuses an odd, zero or fractional size", () => {
    expect(() => writeMp4(track({ width: 1331 }), frames)).toThrow(RangeError);
    expect(() => writeMp4(track({ height: 0 }), frames)).toThrow(RangeError);
    expect(() => writeMp4(track({ width: 10.5 }), frames)).toThrow(RangeError);
  });

  it("refuses a frame rate that does not divide its clock", () => {
    expect(() => writeMp4(track({ fps: 7 }), frames)).toThrow(RangeError);
  });

  it("refuses frames without the encoder's description", () => {
    expect(() => writeMp4(track({ description: new Uint8Array() }), frames)).toThrow(/avc: \{ format: "avc" \}/);
  });

  it("refuses no frames, or a first frame that is not a key frame", () => {
    expect(() => writeMp4(track(), [])).toThrow();
    expect(() => writeMp4(track(), samples(5).slice(1))).toThrow(/key frame/);
  });

  it("refuses frames out of order, as B-frames would give", () => {
    const reordered = samples(5);
    reordered[3].timestamp = reordered[2].timestamp;

    expect(() => writeMp4(track(), reordered)).toThrow(/B-frames/);
  });

  it("refuses a file over 4 GB before allocating it", () => {
    // Frames that claim 1.5 GB each and throw if their bytes are read, so that a missing
    // guard fails at once instead of copying gigabytes.
    const claimed = (): Uint8Array =>
      new Proxy(new Uint8Array(0), {
        get(target, key): unknown {
          if (key === "length") {
            return 0x60000000;
          }
          if (typeof key === "string" && /^\d+$/.test(key)) {
            throw new Error("A frame's bytes were read.");
          }
          return Reflect.get(target, key);
        },
      });
    const huge = [0, 1, 2].map((index) => ({ data: claimed(), key: index === 0, timestamp: index }));

    expect(() => writeMp4(track(), huge)).toThrow(/4 GB/);
  });
});
