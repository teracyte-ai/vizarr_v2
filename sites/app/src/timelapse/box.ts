/**
 * A rectangle of whole pixels, `x` and `y` being its top-left pixel. Which resolution level
 * the pixels belong to is up to whoever holds it.
 */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
