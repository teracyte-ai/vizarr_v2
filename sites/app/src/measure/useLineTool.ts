import type { PixelSourceInfo, PluginPointer } from "@biongff/vizarr";
import type { Layer } from "deck.gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  type DrawnLine,
  type Segment,
  clampToImage,
  formatLength,
  isOnImage,
  lineColor,
  lineLabel,
  lineLength,
  lineSamples,
  nextNumber,
  planeKey,
  planeOf,
} from "./line";
import { FADED_ALPHA, type LineMark, lineLayers } from "./line-layers";
import { log } from "./logger";
import { type PixelSize, imagePointLocator, imageSize, pixelSizeOf } from "./pixels";
import { readMeans, tileCacheFor } from "./tile-cache";

/** A drag shorter than this, in screen pixels, is a click, and draws nothing. */
const MIN_DRAG_PX = 4;

export interface LineTool {
  /** The lines and their labels, for the viewer's `additionalLayers`. */
  layers: Layer[];
  /** Every line in the field of view, oldest first. */
  lines: DrawnLine[];
  /** The line whose row is open in the card, drawn wider on the image. Null for none. */
  selectedId: number | null;
  /** The pixel size of the lengths are in, or null while no single image is on screen. */
  pixelSize: PixelSize | null;
  select: (id: number | null) => void;
  rename: (id: number, name: string) => void;
  remove: (id: number) => void;
  clear: () => void;
  /** Hand these to the viewer's drag props while measuring. */
  onDragStart: (pointer: PluginPointer) => void;
  onDrag: (pointer: PluginPointer) => void;
  onDragEnd: (pointer: PluginPointer) => void;
}

/** A line being drawn. */
interface Draft {
  segment: Segment;
  /** Where the drag began on the canvas, to tell a drag from a click. */
  startScreen: [number, number];
}

/** The part of a source URL that names the image, without the query a new SAS token changes. */
function fieldOf(sourceUrl: string | null): string | null {
  return sourceUrl === null ? null : sourceUrl.split("?")[0];
}

/**
 * Drawing lines on the image, with each one's length and the mean of every channel along it.
 * Lines last only as long as the field of view they were drawn in. Changing Z or T keeps them,
 * faded on other other planes. Drawing is possible only while `enabled`, but the lines stay on
 * screen either way.
 */
export function useLineTool(pixelSource: PixelSourceInfo | null, enabled: boolean, sourceUrl: string | null): LineTool {
  const [lines, setLines] = useState<DrawnLine[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  // The drag handlers read the draft from here, as deck.gl can call them again before
  // React has rendered the last change.
  const draftRef = useRef<Draft | null>(null);
  const nextId = useRef(1);

  const setDraft = useCallback((next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  // Leaving the field of view discards its lines.
  const field = fieldOf(sourceUrl);
  const [linesField, setLinesField] = useState(field);
  if (field !== linesField) {
    setLinesField(field);
    setLines([]);
    setSelectedId(null);
  }

  const level = pixelSource?.levels[0];
  const pixelSize = useMemo(() => (level ? pixelSizeOf(level) : null), [level]);
  const toImage = useMemo(() => (pixelSource ? imagePointLocator(pixelSource) : null), [pixelSource]);
  const size = useMemo(() => (pixelSource ? imageSize(pixelSource) : null), [pixelSource]);

  const onDragStart = useCallback(
    (pointer: PluginPointer) => {
      if (!enabled || !toImage || !size) {
        return;
      }
      const start = toImage(pointer.coordinate);
      // A line starts on the image or not at all.
      if (isOnImage(start, size)) {
        setDraft({ segment: [start, start], startScreen: pointer.screen });
      }
    },
    [enabled, toImage, size, setDraft],
  );

  const onDrag = useCallback(
    (pointer: PluginPointer) => {
      const current = draftRef.current;
      if (current && toImage && size) {
        setDraft({ ...current, segment: [current.segment[0], clampToImage(toImage(pointer.coordinate), size)] });
      }
    },
    [toImage, size, setDraft],
  );

  const onDragEnd = useCallback(
    (pointer: PluginPointer) => {
      const current = draftRef.current;
      setDraft(null);
      if (!current || !pixelSource || !toImage || !size) {
        return;
      }
      const [startX, startY] = current.startScreen;
      if (Math.hypot(pointer.screen[0] - startX, pointer.screen[1] - startY) < MIN_DRAG_PX) {
        return;
      }
      const segment: Segment = [current.segment[0], clampToImage(toImage(pointer.coordinate), size)];
      const selections = pixelSource.channels.map((channel) => channel.selection);
      const line: Omit<DrawnLine, "number"> = {
        id: nextId.current,
        name: "",
        segment,
        plane: planeOf(selections[0] ?? [], pixelSource.axisLabels),
        channels: pixelSource.channels.map((channel) => channel.name),
        means: null,
        failed: false,
      };
      nextId.current += 1;
      setLines((previous) => [...previous, { ...line, number: nextNumber(previous) }]);
      // The newest line opens in the card, where its values appear once read.
      setSelectedId(line.id);

      // The line may be gone by the time its values arrive, which leaves nothing to update.
      const update = (change: Partial<DrawnLine>): void =>
        setLines((previous) => previous.map((item) => (item.id === line.id ? { ...item, ...change } : item)));
      readMeans(tileCacheFor(pixelSource.levels[0]), selections, lineSamples(segment, size)).then(
        (means) => update({ means }),
        (error: unknown) => {
          log.warn("Could not read the pixels along the line", error);
          update({ failed: true });
        },
      );
    },
    [pixelSource, toImage, size, setDraft],
  );

  const rename = useCallback((id: number, name: string) => {
    setLines((previous) => previous.map((line) => (line.id === id ? { ...line, name: name.trim() } : line)));
  }, []);

  const remove = useCallback((id: number) => {
    setLines((previous) => previous.filter((line) => line.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  }, []);

  const clear = useCallback(() => {
    setLines([]);
    setSelectedId(null);
  }, []);

  // Escape drops the line being drawn.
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

  // Leaving the tool mid-drag leaves no half-drawn line behind.
  useEffect(() => {
    if (!enabled) {
      setDraft(null);
    }
  }, [enabled, setDraft]);

  const currentPlane = pixelSource
    ? planeKey(planeOf(pixelSource.channels[0]?.selection ?? [], pixelSource.axisLabels))
    : null;
  const modelMatrix = pixelSource?.modelMatrix;
  const layers = useMemo(() => {
    if (!modelMatrix || !pixelSize) {
      return [];
    }
    const marks: LineMark[] = lines.map((line) => {
      const onThisPlane = planeKey(line.plane) === currentPlane;

      return {
        segment: line.segment,
        color: lineColor(line.number),
        alpha: onThisPlane ? 255 : FADED_ALPHA,
        selected: line.id === selectedId,
        label: lineLabel(line, onThisPlane, pixelSize),
      };
    });
    if (draft) {
      marks.push({
        segment: draft.segment,
        color: lineColor(nextNumber(lines)),
        alpha: 255,
        selected: false,
        label: formatLength(lineLength(draft.segment, pixelSize), pixelSize.unit),
      });
    }

    return marks.length === 0 ? [] : lineLayers(marks, modelMatrix);
  }, [lines, draft, selectedId, currentPlane, modelMatrix, pixelSize]);

  return {
    layers,
    lines,
    selectedId,
    pixelSize,
    select: setSelectedId,
    rename,
    remove,
    clear,
    onDragStart,
    onDrag,
    onDragEnd,
  };
}
