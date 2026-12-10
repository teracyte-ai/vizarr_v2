import type { Pixel } from "./pixels";

/** One tile as a pixel source returns it, rows laid end to end. */
interface Tile {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** The part of a pixel source the cache reads through. */
export interface TileReader {
  tileSize: number;
  getTile(options: { x: number; y: number; selection: number[] }): Promise<Tile>;
}

/** Tiles kept, as the spec sets: enough for the area the pointer moves around in. */
const DEFAULT_CAPACITY = 256;

/**
 * Recently read tiles of one resolution level, the least recently used dropped first.
 * Reads are kept as promises, so asking again for a tile still on its way shares the
 * request instead of sending another.
 */
export class TileCache {
  readonly #reader: TileReader;
  readonly #capacity: number;
  readonly #tiles = new Map<string, Promise<Tile>>();

  constructor(reader: TileReader, capacity: number = DEFAULT_CAPACITY) {
    this.#reader = reader;
    this.#capacity = capacity;
  }

  get tileSize(): number {
    return this.#reader.tileSize;
  }

  /** The tile at column `x`, row `y` of the tile grid, for one channel at one Z and T. */
  read(selection: number[], x: number, y: number): Promise<Tile> {
    const key = `${selection.join(",")}|${x}|${y}`;
    const cached = this.#tiles.get(key);
    if (cached) {
      // Moved to the end, so the map's order stays least recently used first.
      this.#tiles.delete(key);
      this.#tiles.set(key, cached);

      return cached;
    }
    const request = this.#reader.getTile({ x, y, selection });
    // A failed read is not kept, so the next hover tries again.
    request.catch(() => {
      if (this.#tiles.get(key) === request) {
        this.#tiles.delete(key);
      }
    });
    this.#tiles.set(key, request);
    if (this.#tiles.size > this.#capacity) {
      const oldest = this.#tiles.keys().next().value;
      if (oldest !== undefined) {
        this.#tiles.delete(oldest);
      }
    }

    return request;
  }
}

const caches = new WeakMap<TileReader, TileCache>();

/**
 * The cache for one resolution level, shared by everything that reads it, so the hover
 * readout and the lines fetch a tile once between them. It lasts as long as the level.
 */
export function tileCacheFor(reader: TileReader): TileCache {
  let cache = caches.get(reader);
  if (!cache) {
    cache = new TileCache(reader);
    caches.set(reader, cache);
  }

  return cache;
}

/**
 * The value of pixel `[x, y]` in the tile at `column`, `row`. Tiles at the image's edge
 * are cut short, so a row is the tile's own width long.
 */
function valueAt(tile: Tile, size: number, column: number, row: number, [x, y]: Pixel): number {
  return tile.data[(y - row * size) * tile.width + (x - column * size)];
}

/** The value of one full resolution pixel in each of the given channels. */
export function readPixel(cache: TileCache, selections: number[][], pixel: Pixel): Promise<number[]> {
  const size = cache.tileSize;
  const column = Math.floor(pixel[0] / size);
  const row = Math.floor(pixel[1] / size);

  return Promise.all(
    selections.map(async (selection) => valueAt(await cache.read(selection, column, row), size, column, row, pixel)),
  );
}

/**
 * The mean of the given pixels in each of the given channels. A pixel listed twice counts
 * twice, as a line's samples can. Each tile the pixels fall in is read once per channel.
 */
export function readMeans(cache: TileCache, selections: number[][], pixels: Pixel[]): Promise<number[]> {
  const size = cache.tileSize;
  const byTile = new Map<string, { column: number; row: number; pixels: Pixel[] }>();
  for (const pixel of pixels) {
    const column = Math.floor(pixel[0] / size);
    const row = Math.floor(pixel[1] / size);
    const key = `${column}|${row}`;
    const group = byTile.get(key);
    if (group) {
      group.pixels.push(pixel);
    } else {
      byTile.set(key, { column, row, pixels: [pixel] });
    }
  }
  const groups = [...byTile.values()];

  return Promise.all(
    selections.map(async (selection) => {
      const tiles = await Promise.all(groups.map((group) => cache.read(selection, group.column, group.row)));
      let sum = 0;
      for (const [index, group] of groups.entries()) {
        for (const pixel of group.pixels) {
          sum += valueAt(tiles[index], size, group.column, group.row, pixel);
        }
      }

      return sum / pixels.length;
    }),
  );
}
