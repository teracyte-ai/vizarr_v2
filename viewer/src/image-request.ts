/**
 * @module
 * How a host asks for an image to be opened, and how the settings on screen carry over to it.
 */
import type { BaseLayerProps } from "./layers/viv-layers";
import type { SourceData, VizarrLayer } from "./state";
import { MAX_CHANNELS, getLayerSize } from "./utils";

export type StateMode = "keep" | "reset";

/** The parts of the view a request can keep. */
export type ImageAspect = "viewState" | "channels" | "t" | "z";

type Axis = "t" | "z";

/**
 * How to open an image. "keep" carries over what is on screen where it fits the new image.
 * Anything "reset" or left out opens as it would for the first time.
 */
export interface ImageRequest {
  /** Zoom and position, kept when the new image has the same size. */
  viewState?: StateMode;
  /** Each channel's contrast limits, visibility and color, matched by name, and the image's opacity. */
  channels?: StateMode;
  t?: StateMode | number;
  z?: StateMode | number;
}

/** What happened to the last load. */
export interface LoadInfo {
  source: string;
  status: "loading" | "loaded" | "error";
  error?: string;
  /** What carried over from the image before. Only for an image a request opened. */
  kept?: ImageAspect[];
  /** What did not. Only for an image a request opened. */
  reset?: ImageAspect[];
}

type CarriedSource = Pick<SourceData, "names" | "channel_axis" | "axis_labels">;

/** The image on screen, as it is now. */
export interface ImageOnScreen {
  source: CarriedSource;
  layerProps: BaseLayerProps;
}

/** The image about to be shown, with the file's own settings. */
export interface ImageToOpen<P extends BaseLayerProps> {
  source: CarriedSource & Pick<SourceData, "contrast_limits" | "loader">;
  layerProps: P;
}

export interface OpenedImage<P extends BaseLayerProps> {
  layerProps: P;
  kept: ImageAspect[];
  reset: ImageAspect[];
}

/**
 * The settings `next` opens with, and what carried over to it. `fileSelection` is the plane the
 * file itself opens on.
 */
export function openImage<P extends BaseLayerProps>(
  previous: ImageOnScreen | null,
  next: ImageToOpen<P>,
  request: ImageRequest,
  fileSelection: ReadonlyArray<number>,
): OpenedImage<P> {
  const kept: ImageAspect[] = [];
  const reset: ImageAspect[] = [];
  const report = (aspect: ImageAspect, isKept: boolean): void => {
    (isKept ? kept : reset).push(aspect);
  };

  const sameSize = previous !== null && extentOf(previous.layerProps) === extentOf(next.layerProps);
  report("viewState", request.viewState === "keep" && sameSize);

  const channels = request.channels === "keep" && previous ? carryChannels(previous, next, fileSelection) : null;
  report("channels", channels !== null);
  let layerProps: P = channels ? { ...next.layerProps, ...channels } : next.layerProps;

  for (const axis of ["t", "z"] as const) {
    const index = next.source.axis_labels.indexOf(axis);
    const max = index === -1 ? 0 : next.source.loader[0].shape[index] - 1;
    const wanted = request[axis];
    let value = fileSelection[index] ?? 0;
    let isKept = false;
    if (wanted !== undefined && wanted !== "reset") {
      const asked = wanted === "keep" ? planeOnScreen(previous, axis) : wanted;
      isKept = asked !== undefined && asked >= 0 && asked <= max;
      value = isKept ? (asked as number) : 0;
    }
    report(axis, isKept);
    if (index !== -1) {
      const selections = layerProps.selections.map((selection) => {
        const moved = [...selection];
        moved[index] = value;
        return moved;
      });
      layerProps = { ...layerProps, selections };
    }
  }

  return { layerProps, kept, reset };
}

function extentOf(layerProps: BaseLayerProps): string {
  const { width, height } = getLayerSize({ props: layerProps } as unknown as VizarrLayer);
  return `${width}x${height}`;
}

function planeOnScreen(previous: ImageOnScreen | null, axis: Axis): number | undefined {
  return previous?.layerProps.selections[0]?.[previous.source.axis_labels.indexOf(axis)];
}

/** A key per channel. Its name, and which of the channels with that name it is. */
function channelKeys(names: ReadonlyArray<string>): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    return `${name}\u0000${nth}`;
  });
}

function channelOf(source: CarriedSource, selection: ReadonlyArray<number>): number {
  return source.channel_axis === null ? 0 : selection[source.channel_axis];
}

/**
 * The channel list for `next`. The ones on screen, in their order and with their settings, then
 * any the image before did not have, as the file has them. So a channel the user removed stays
 * removed, and one they added stays. The image's opacity comes with them. Null when the two
 * images have no channel in common.
 */
function carryChannels<P extends BaseLayerProps>(
  previous: ImageOnScreen,
  next: ImageToOpen<P>,
  fileSelection: ReadonlyArray<number>,
) {
  const previousKeys = channelKeys(previous.source.names);
  const keys = channelKeys(next.source.names);
  if (!keys.some((key) => previousKeys.includes(key))) {
    return null;
  }

  const onScreen = previous.layerProps;
  const carried = onScreen.selections.flatMap((selection, i) => {
    const index = keys.indexOf(previousKeys[channelOf(previous.source, selection)]);
    if (index === -1) {
      return [];
    }
    return [
      {
        index,
        color: onScreen.colors[i],
        visible: onScreen.channelsVisible[i],
        limits: onScreen.contrastLimits[i],
      },
    ];
  });
  const file = next.layerProps;
  const added = file.selections.flatMap((selection, i) => {
    const index = channelOf(next.source, selection);
    if (previousKeys.includes(keys[index])) {
      return [];
    }
    return [{ index, color: file.colors[i], visible: file.channelsVisible[i], limits: file.contrastLimits[i] }];
  });
  const channels = [...carried, ...added].slice(0, MAX_CHANNELS);
  const { channel_axis } = next.source;

  return {
    selections: channels.map(({ index }) => {
      const selection = [...fileSelection];
      if (channel_axis !== null) {
        selection[channel_axis] = index;
      }
      return selection;
    }),
    colors: channels.map((channel) => channel.color),
    channelsVisible: channels.map((channel) => channel.visible),
    contrastLimits: channels.map((channel) => channel.limits),
    // Widened where needed, so the panel's slider can show the limits carried over.
    contrastLimitsRange: channels.map(({ index, limits }): [number, number] => {
      const [min, max] = next.source.contrast_limits[index] ?? [0, 255];
      return [Math.min(min, limits[0]), Math.max(max, limits[1])];
    }),
    opacity: onScreen.opacity,
  };
}
