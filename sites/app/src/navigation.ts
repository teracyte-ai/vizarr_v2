/**
 * Tells the viewer moving to another image from the viewer repeating where it already was.
 * The viewer keeps reporting the image on screen until the next one has loaded. After the
 * browser's `Back` the app has already moved on, so that report names the image being left,
 * and following it would undo the `Back`.
 * Returns a function to call with each report. It answers whether the image, or the trail
 * that leads to it, differs from the report before.
 */
export function createMoveDetector(): (source: string, trail: readonly string[]) => boolean {
  let last: string | null = null;
  return (source, trail) => {
    const place = [source, ...trail].join("\u0000");
    if (place === last) {
      return false;
    }
    last = place;
    return true;
  };
}
