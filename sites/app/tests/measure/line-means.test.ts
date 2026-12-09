import { expect, test } from "vitest";
import { type Segment, lineSamples } from "../../src/measure/line";
import { TileCache, readMeans } from "../../src/measure/tile-cache";

/**
 * A 600 by 400 image in tiles of 256, so lines can cross tile edges. Each value says
 * where it came from (channel * 1,000,000 + column * 1,000 + row), the same image
 * line_reference.py builds with numpy.
 */
const WIDTH = 600;
const HEIGHT = 400;
const TILE = 256;

function fakeLevel() {
  const requests: string[] = [];
  const level = {
    tileSize: TILE,
    async getTile({ x, y, selection }: { x: number; y: number; selection: number[] }) {
      requests.push(`${selection.join(",")}|${x}|${y}`);
      const width = Math.min(TILE, WIDTH - x * TILE);
      const height = Math.min(TILE, HEIGHT - y * TILE);
      const data = new Uint32Array(width * height);
      for (let row = 0; row < height; row += 1) {
        for (let column = 0; column < width; column += 1) {
          data[row * width + column] = selection[0] * 1_000_000 + (x * TILE + column) * 1000 + (y * TILE + row);
        }
      }
      return { data, width, height };
    },
  };
  return { level, requests };
}

const CHANNELS = [[0], [1]];

/** Each line with the sample count and the means line_reference.py computes with numpy. */
const CASES: Array<[name: string, segment: Segment, samples: number, means: [number, number]]> = [
  [
    "inside one tile",
    [
      [10.5, 20.5],
      [50.5, 20.5],
    ],
    41,
    [30020, 1030020],
  ],
  [
    "across tile edges",
    [
      [250.2, 240.7],
      [270.9, 280.1],
    ],
    46,
    [260325.108696, 1260325.108696],
  ],
  [
    "to the far corner",
    [
      [100, 390],
      [600, 400],
    ],
    501,
    [350392.512974, 1350392.512974],
  ],
  [
    "shorter than a pixel",
    [
      [5.3, 5.3],
      [5.6, 5.4],
    ],
    2,
    [5005, 1005005],
  ],
];

test.each(CASES)("The mean along a line %s matches numpy", async (_name, segment, samples, means) => {
  const pixels = lineSamples(segment, [WIDTH, HEIGHT]);
  expect(pixels).toHaveLength(samples);

  const got = await readMeans(new TileCache(fakeLevel().level), CHANNELS, pixels);
  expect(got[0]).toBeCloseTo(means[0], 5);
  expect(got[1]).toBeCloseTo(means[1], 5);
});

test("Each tile a line crosses is read once per channel", async () => {
  const { level, requests } = fakeLevel();
  const pixels = lineSamples(
    [
      [250.2, 240.7],
      [270.9, 280.1],
    ],
    [WIDTH, HEIGHT],
  );
  await readMeans(new TileCache(level), CHANNELS, pixels);
  expect([...requests].sort()).toEqual(["0|0|0", "0|1|0", "0|1|1", "1|0|0", "1|1|0", "1|1|1"]);
});
