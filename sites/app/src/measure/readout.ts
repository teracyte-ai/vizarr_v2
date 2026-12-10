import type { Pixel, PixelSize } from "./pixels";

/** Where the readout sits: fixed in the image's bottom-left corner, or beside the pointer. */
export type ReadoutPlacement = "corner" | "pointer";

/** Offsets from the canvas's edges, in CSS pixels. */
export interface ReadoutPosition {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

/** Space kept between the box and the panel, the canvas's edges, or the pointer. */
export const READOUT_GAP = 12;

/**
 * Where to put the readout. Beside the pointer it takes the side with more room, so it
 * stays on the canvas without having to be measured first; with no pointer position it
 * falls back to the corner.
 */
export function readoutPosition(
  placement: ReadoutPlacement,
  panelInset: number,
  screen: [number, number] | null,
  viewport: { width: number; height: number } | null,
): ReadoutPosition {
  if (placement === "pointer" && screen && viewport) {
    const [x, y] = screen;

    return {
      ...(x > viewport.width / 2 ? { right: viewport.width - x + READOUT_GAP } : { left: x + READOUT_GAP }),
      ...(y > viewport.height / 2 ? { bottom: viewport.height - y + READOUT_GAP } : { top: y + READOUT_GAP }),
    };
  }

  return { left: panelInset + READOUT_GAP, bottom: READOUT_GAP };
}

/** A pixel value as read: whole numbers in full, others to four significant figures. */
export function formatValue(value: number): string {
  return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toPrecision(4);
}

/** The pixel's column and row, and the position of its center in physical units (when known). */
export function formatPosition([x, y]: Pixel, size: PixelSize | null): string {
  if (!size) {
    return `x ${x}, y ${y}`;
  }
  const centerX = ((x + 0.5) * size.x).toFixed(1);
  const centerY = ((y + 0.5) * size.y).toFixed(1);

  return `x ${x}, y ${y} (${centerX}, ${centerY} ${size.unit})`;
}
