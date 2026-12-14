import type { Matrix4 } from "math.gl";

import type { Segment } from "./line";

/** How far in going to a line may zoom, so a line a fraction of a pixel long has a limit. */
const MAX_ZOOM = 8;

/** The share of the visible width or height a line spans once gone to. */
const SPAN = 0.5;

/**
 * The view that centers a line in the part of the canvas the left panel leaves visible,
 * zoomed so the line spans half of it. `panelInset` is the viewer's, in CSS pixels.
 */
export function viewOfLine(
  segment: Segment,
  modelMatrix: Matrix4,
  viewport: { width: number; height: number },
  panelInset: number,
): { target: [number, number]; zoom: number } {
  const [startX, startY] = modelMatrix.transformAsPoint([segment[0][0], segment[0][1], 0]);
  const [endX, endY] = modelMatrix.transformAsPoint([segment[1][0], segment[1][1], 0]);
  const length = Math.hypot(endX - startX, endY - startY);
  const room = Math.min(viewport.width - panelInset, viewport.height) * SPAN;
  const zoom = length > 0 ? Math.min(Math.log2(room / length), MAX_ZOOM) : MAX_ZOOM;
  // The view's target is the canvas' center. The visible part's center is half the panel's
  // width to the right of it, so the target moves left by that, in world units.
  const shift = panelInset / 2 / 2 ** zoom;

  return { target: [(startX + endX) / 2 - shift, (startY + endY) / 2], zoom };
}

/**
 * How far to scroll a list so that a row in it is in sight. As little as possible, and only
 * as far as the row's top when the row is taller than the list.
 */
export function scrollToShow(top: number, bottom: number, height: number): number {
  if (top < 0) {
    return top;
  }

  if (bottom > height) {
    return Math.min(bottom - height, top);
  }

  return 0;
}
