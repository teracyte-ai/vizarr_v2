import type { PixelSourceInfo, PluginPointer } from "@biongff/vizarr";
import type { Layer } from "deck.gl";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Point, clampToImage, fieldOf, imagePointLocator, imageSize, isOnImage } from "../../shared";
import { type Box, boxFromDrag } from "../box";
import { boxLayers } from "../box-layers";

/** A drag shorter than this, in screen pixels, is a click, and draws nothing. */
const MIN_DRAG_PX = 4;

export interface BoxTool {
  /** The area the video shows, in whole full resolution pixels. Null until one is drawn. */
  box: Box | null;
  /** The box, or the one being drawn, for the viewer's `additionalLayers`. */
  layers: Layer[];
  /** Hand these to the viewer's drag props while the tool is on. */
  onDragStart: (pointer: PluginPointer) => void;
  onDrag: (pointer: PluginPointer) => void;
  onDragEnd: (pointer: PluginPointer) => void;
}

/** A box being drawn. */
interface Draft {
  start: Point;
  end: Point;
  /** Where the drag began on the canvas, to tell a drag from a click. */
  startScreen: [number, number];
}

/**
 * Drawing the time-lapse's box on the image. Dragging again replaces it, and Esc cancels the
 * one being drawn. The box lasts only while the tool is on, in the FOV it was drawn in.
 */
export function useBoxTool(pixelSource: PixelSourceInfo | null, enabled: boolean, sourceUrl: string | null): BoxTool {
  const [box, setBox] = useState<Box | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  // The drag handlers read the draft from here, as deck.gl can call them again before
  // React has rendered the last change.
  const draftRef = useRef<Draft | null>(null);

  const setDraft = useCallback((next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  // Turning the tool off, or leaving the FOV, discards the box.
  const owner = enabled ? fieldOf(sourceUrl) : null;
  const [boxOwner, setBoxOwner] = useState(owner);
  if (owner !== boxOwner) {
    setBoxOwner(owner);
    setBox(null);
  }
  useEffect(() => {
    if (owner === null) {
      setDraft(null);
    }
  }, [owner, setDraft]);

  const toImage = useMemo(() => (pixelSource ? imagePointLocator(pixelSource) : null), [pixelSource]);
  const size = useMemo(() => (pixelSource ? imageSize(pixelSource) : null), [pixelSource]);

  const onDragStart = useCallback(
    (pointer: PluginPointer) => {
      if (!enabled || !toImage || !size) {
        return;
      }
      const start = toImage(pointer.coordinate);
      // A box starts on the image or not at all.
      if (isOnImage(start, size)) {
        setDraft({ start, end: start, startScreen: pointer.screen });
      }
    },
    [enabled, toImage, size, setDraft],
  );

  const onDrag = useCallback(
    (pointer: PluginPointer) => {
      const current = draftRef.current;
      if (current && toImage && size) {
        setDraft({ ...current, end: clampToImage(toImage(pointer.coordinate), size) });
      }
    },
    [toImage, size, setDraft],
  );

  const onDragEnd = useCallback(
    (pointer: PluginPointer) => {
      const current = draftRef.current;
      setDraft(null);
      if (!current || !toImage || !size) {
        return;
      }
      const [startX, startY] = current.startScreen;
      if (Math.hypot(pointer.screen[0] - startX, pointer.screen[1] - startY) < MIN_DRAG_PX) {
        return;
      }
      setBox(boxFromDrag(current.start, clampToImage(toImage(pointer.coordinate), size), size));
    },
    [toImage, size, setDraft],
  );

  // Escape drops the box being drawn, and keeps the one there was.
  const drawing = draft !== null;
  useEffect(() => {
    if (!drawing) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setDraft(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawing, setDraft]);

  const modelMatrix = pixelSource?.modelMatrix;
  const layers = useMemo(() => {
    const shown = draft && size ? boxFromDrag(draft.start, draft.end, size) : box;

    return shown && modelMatrix ? boxLayers(shown, modelMatrix) : [];
  }, [box, draft, size, modelMatrix]);

  return { box, layers, onDragStart, onDrag, onDragEnd };
}
