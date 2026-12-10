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

/** The value of one full-resolution pixel in each of the given channels. */
export function readPixel(cache: TileCache, selections: number[][], [x, y]: Pixel): Promise<number[]> {
  const size = cache.tileSize;
  const column = Math.floor(x / size);
  const row = Math.floor(y / size);

  return Promise.all(
    selections.map(async (selection) => {
      const tile = await cache.read(selection, column, row);
      // Tiles at the image's edge are cut short, so a row is the tile's own width long.
      return tile.data[(y - row * size) * tile.width + (x - column * size)];
    }),
  );
}
