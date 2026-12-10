import { expect, test } from "vitest";
import { TileCache, readPixel, tileCacheFor } from "../../src/measure/tile-cache";

/**
 * A level with 10 pixels wide and 7 tall in tiles of 4, to the last column and row of tiles
 * are cut short, as at a real image's edge.
 * Each value says where it came from (channel * 1,000,000 + column * 1,000 + row).
 */
function fakeLevel(failFirst = false) {
  const requests: string[] = [];
  let failed = false;
  const level = {
    tileSize: 4,
    async getTile({ x, y, selection }: { x: number; y: number; selection: number[] }) {
      requests.push(`${selection.join(",")}|${x}|${y}`);
      if (failFirst && !failed) {
        failed = true;
        throw new Error("network");
      }
      const width = Math.min(4, 10 - x * 4);
      const height = Math.min(4, 7 - y * 4);
      const data = new Uint32Array(width * height);
      for (let row = 0; row < height; row += 1) {
        for (let column = 0; column < width; column += 1) {
          data[row * width + column] = selection[0] * 1_000_000 + (x * 4 + column) * 1000 + (y * 4 + row);
        }
      }
      return { data, width, height };
    },
  };
  return { level, requests };
}

test("A pixel is read from the tile that holds it, in every channel", async () => {
  const { level } = fakeLevel();
  expect(await readPixel(new TileCache(level), [[0], [2]], [5, 2])).toEqual([5002, 2005002]);
});

test("At the image's edge the shorter tile is indexed by its own width", async () => {
  const { level } = fakeLevel();
  // Tile (2, 1) is only 2 pixels wide and 3 tall.
  expect(await readPixel(new TileCache(level), [[1]], [9, 6])).toEqual([1009006]);
});

test("A tile read once is not fetched again", async () => {
  const { level, requests } = fakeLevel();
  const cache = new TileCache(level);
  await readPixel(cache, [[0]], [0, 0]);
  await readPixel(cache, [[0]], [3, 3]);
  expect(requests).toEqual(["0|0|0"]);
});

test("Beyond its capacity the least recently used tile is dropped", async () => {
  const { level, requests } = fakeLevel();
  const cache = new TileCache(level, 2);
  await readPixel(cache, [[0]], [0, 0]); // tile (0, 0)
  await readPixel(cache, [[0]], [4, 0]); // tile (1, 0)
  await readPixel(cache, [[0]], [0, 0]); // (0, 0) again, now the most recent
  await readPixel(cache, [[0]], [8, 0]); // tile (2, 0) pushes out (1, 0)
  await readPixel(cache, [[0]], [0, 0]); // still kept
  await readPixel(cache, [[0]], [4, 0]); // fetched again
  expect(requests).toEqual(["0|0|0", "0|1|0", "0|2|0", "0|1|0"]);
});

test("Everything reading one level shares its cache", async () => {
  const { level } = fakeLevel();
  expect(tileCacheFor(level)).toBe(tileCacheFor(level));
  expect(tileCacheFor(fakeLevel().level)).not.toBe(tileCacheFor(level));
});

test("A failed read is not kept, so the next one tries again", async () => {
  const { level, requests } = fakeLevel(true);
  const cache = new TileCache(level);
  await expect(readPixel(cache, [[0]], [0, 0])).rejects.toThrow("network");
  expect(await readPixel(cache, [[0]], [0, 0])).toEqual([0]);
  expect(requests).toEqual(["0|0|0", "0|0|0"]);
});
