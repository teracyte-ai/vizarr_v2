import { COORDINATE_SYSTEM, type Layer, LineLayer, TextLayer } from "deck.gl";
import type { Matrix4 } from "math.gl";

import type { Color, Segment } from "./line";

/** One line as it is drawn. */
export interface LineMark {
  segment: Segment;
  color: Color;
  /** How opaque, out of 255. Fully on the plane on screen, faded on others. */
  alpha: number;
  selected: boolean;
  label: string;
}

/** The opacity of a line drawn on another plane, out of 255. */
export const FADED_ALPHA = 90;

/** Space between a line's end and its label, in screen pixels. */
const LABEL_GAP = 8;

const LABEL_FONT = "Inter, Helvetica, Arial, sans-serif";

/** Which way the line runs at its end, -1 or 1 on each axis, so its label can sit beyond it. */
function outward([start, end]: Segment): [number, number] {
  return [end[0] >= start[0] ? 1 : -1, end[1] >= start[1] ? 1 : -1];
}

/**
 * The deck.gl layers that draw the lines. A dark outline under each, so it shows on any image,
 * the line itself, and a label past its end, where it covers nothing measured.
 * Positions are in full resolution pixels, and the image's own model matrix places them,
 * as it places the image.
 */
export function lineLayers(marks: LineMark[], modelMatrix: Matrix4): Layer[] {
  const shared = { data: marks, modelMatrix, coordinateSystem: COORDINATE_SYSTEM.CARTESIAN, pickable: false };

  return [
    new LineLayer<LineMark>({
      ...shared,
      id: "measure-line-outlines",
      getSourcePosition: (mark) => mark.segment[0],
      getTargetPosition: (mark) => mark.segment[1],
      getColor: (mark) => [0, 0, 0, mark.alpha],
      getWidth: (mark) => (mark.selected ? 5 : 4),
      widthUnits: "pixels",
    }),
    new LineLayer<LineMark>({
      ...shared,
      id: "measure-lines",
      getSourcePosition: (mark) => mark.segment[0],
      getTargetPosition: (mark) => mark.segment[1],
      getColor: (mark) => [...mark.color, mark.alpha],
      getWidth: (mark) => (mark.selected ? 3 : 2),
      widthUnits: "pixels",
    }),
    new TextLayer<LineMark>({
      ...shared,
      id: "measure-line-labels",
      getPosition: (mark) => mark.segment[1],
      getText: (mark) => mark.label,
      getSize: 12,
      getColor: (mark) => [...mark.color, mark.alpha],
      getTextAnchor: (mark) => (outward(mark.segment)[0] > 0 ? "start" : "end"),
      getAlignmentBaseline: (mark) => (outward(mark.segment)[1] > 0 ? "top" : "bottom"),
      getPixelOffset: (mark) => {
        const [x, y] = outward(mark.segment);

        return [x * LABEL_GAP, y * LABEL_GAP];
      },
      background: true,
      getBackgroundColor: (mark) => [20, 20, 20, Math.round(mark.alpha * 0.8)],
      backgroundPadding: [6, 4],
      fontFamily: LABEL_FONT,
      lineHeight: 1.3,
      // The default covers ASCII only, and the labels hold "µ".
      characterSet: "auto",
    }),
  ];
}
