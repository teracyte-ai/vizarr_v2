import type { PixelSourceInfo } from "@biongff/vizarr";
import { useEffect, useMemo, useState } from "react";

import { log } from "./logger";
import { type PlateAttrs, magnificationOf, pixelSizeAt, plateAttrsUrl } from "./magnification";
import { type PixelSize, pixelSizeOf } from "./pixels";

/**
 * The pixel size of the image on screen. The file's own size when it gives one, and otherwise
 * worked out from the magnification, which the assay's plate tells. Null when neither is known,
 * as a length in the wrong unit is worse than one in pixels.
 */
export function usePixelSize(pixelSource: PixelSourceInfo | null, sourceUrl: string | null): PixelSize | null {
  const level = pixelSource?.levels[0];
  const fromFile = useMemo(() => (level ? pixelSizeOf(level) : null), [level]);
  const plateUrl = level && !fromFile && sourceUrl ? plateAttrsUrl(sourceUrl) : null;
  // Kept with the plate it came from, so it is never used for another one.
  const [fromPlate, setFromPlate] = useState<{ plateUrl: string; size: PixelSize | null } | null>(null);

  useEffect(() => {
    if (!plateUrl) {
      return;
    }
    const controller = new AbortController();
    const read = async (): Promise<void> => {
      const response = await fetch(plateUrl, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`The server answered ${response.status}`);
      }
      const magnification = magnificationOf((await response.json()) as PlateAttrs);
      setFromPlate({ plateUrl, size: magnification ? pixelSizeAt(magnification) : null });
    };
    read().catch((error: unknown) => {
      if (!controller.signal.aborted) {
        log.warn("Could not read the plate, so lengths are in pixels", error);
      }
    });

    return () => controller.abort();
  }, [plateUrl]);

  return fromFile ?? (fromPlate?.plateUrl === plateUrl ? fromPlate.size : null);
}
