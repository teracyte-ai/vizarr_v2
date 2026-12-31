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

/**
 * Whether a viewer report is of an image the app has already moved past. One with no way back,
 * other than the image a host last asked for. The host's next request can arrive before the
 * report of its last one does, and following that report would undo the request. A drill-down
 * carries a trail, so it is still followed. `asked` is null unless a host's request is the last
 * thing that moved the app.
 */
export function isLateReport(asked: string | null, source: string, trail: readonly string[]): boolean {
  return asked !== null && trail.length === 0 && source !== asked;
}
