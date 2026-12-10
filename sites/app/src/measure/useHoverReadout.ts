import type { PixelSourceInfo } from "@biongff/vizarr";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { log } from "./logger";
import { type Pixel, pixelLocator } from "./pixels";
import { readPixel, tileCacheFor } from "./tile-cache";

/**
 * How long the pointer rests on a pixel before it is read, so that sweeping across the
 * image does not fetch a tile for every pixel passed over.
 */
const HOVER_DELAY_MS = 60;

/** What the readout shows. */
export interface HoverReadoutState {
  /** The full resolution pixel under the pointer. */
  pixel: Pixel;
  /** Where the pointer is on the canvas, for a readout placed beside it. */
  screen: [number, number] | null;
  /** The pixel's value in each channel, in the order of `pixelSource.channels`. Null until read. */
  values: number[] | null;
}

export interface HoverReadout {
  /** Hand to the viewer's `onPluginHover` while measuring. */
  onHover: (coordinate: [number, number] | null, screen: [number, number] | null) => void;
  /** What to show, or null when the readout is off or the pointer is not on the image. */
  readout: HoverReadoutState | null;
}

const selectionsKey = (selections: number[][]): string => selections.map((s) => s.join(",")).join(";");

/**
 * The channels' selections, kept as the same array while their contents are unchanged:
 * the pixel source is rebuilt on every contrast change, which should not read again.
 */
function useStableSelections(pixelSource: PixelSourceInfo | null): number[][] {
  const next = pixelSource?.channels.map((channel) => channel.selection) ?? [];
  const ref = useRef(next);

  if (selectionsKey(ref.current) !== selectionsKey(next)) {
    ref.current = next;
  }

  return ref.current;
}

/** The pixel under the pointer and its value in every channel on screen, while `enabled`. */
export function useHoverReadout(pixelSource: PixelSourceInfo | null, enabled: boolean): HoverReadout {
  const [hovered, setHovered] = useState<Omit<HoverReadoutState, "values"> | null>(null);
  const [read, setRead] = useState<{ pixel: Pixel; selections: number[][]; values: number[] } | null>(null);
  const locate = useMemo(() => (pixelSource ? pixelLocator(pixelSource) : null), [pixelSource]);
  const level = pixelSource?.levels[0];
  // One cache per image, shared with the line tool.
  const cache = useMemo(() => (level ? tileCacheFor(level) : null), [level]);
  const selections = useStableSelections(pixelSource);

  const onHover = useCallback(
    (coordinate: [number, number] | null, screen: [number, number] | null) => {
      const pixel = coordinate && locate ? locate(coordinate) : null;
      setHovered(pixel ? { pixel, screen } : null);
    },
    [locate],
  );

  // Forget the pointer when measuring stops or the image goes, so coming back does not
  // show a pixel from before.
  useEffect(() => {
    if (!enabled || !locate) {
      setHovered(null);
    }
  }, [enabled, locate]);

  const x = hovered?.pixel[0];
  const y = hovered?.pixel[1];
  useEffect(() => {
    if (!cache || x === undefined || y === undefined || selections.length === 0) {
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      readPixel(cache, selections, [x, y]).then(
        (values) => {
          if (current) {
            setRead({ pixel: [x, y], selections, values });
          }
        },
        (error: unknown) => {
          if (current) {
            log.warn("Could not read the pixel under the pointer", error);
          }
        },
      );
    }, HOVER_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [cache, selections, x, y]);

  if (!enabled || !hovered) {
    return { onHover, readout: null };
  }
  // Values are shown only for the pixel and channels they were read for.
  const values =
    read && read.selections === selections && read.pixel[0] === hovered.pixel[0] && read.pixel[1] === hovered.pixel[1]
      ? read.values
      : null;

  return { onHover, readout: { ...hovered, values } };
}
