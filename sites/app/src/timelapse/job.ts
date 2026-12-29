import type { PixelSourceChannel, PixelSourceInfo } from "@biongff/vizarr";
import type { Box } from "./box";
import { shownOpacity } from "./color";
import { videoBitrate } from "./encoder-config";
import { MIN_FRAMES } from "./missing";
import { levelSizes, planOutput, sizeProblem } from "./output-size";

/** One channel of the video, as it was on screen when the job was made. */
export interface JobChannel {
  /** An index for every axis of the level that is read. Its t is replaced by each frame's. */
  selection: number[];
  color: [number, number, number];
  contrastLimits: [min: number, max: number];
}

/**
 * Everything the new tab needs to make a video, as plain data. It is a copy of what was on screen
 * at the click, so later changes in the viewer leave the video alone.
 */
export interface TimelapseJob {
  version: 1;
  /** Where the level that is read lives. It may carry an access token, so it is never shown. */
  levelUrl: string;
  axisLabels: string[];
  /** One per timepoint, in the order the video plays them. */
  frames: Array<{ t: number }>;
  box: Box;
  scale: number;
  width: number;
  height: number;
  channels: JobChannel[];
  /** How opaque the image is on screen, which is not the slider's number. */
  opacity: number;
  fps: number;
  bitrate: number;
  fileName: string;
}

/** What a job reads from the viewer's pixel source. */
export type JobImage = Pick<PixelSourceInfo, "axisLabels" | "opacity"> & {
  levels: ReadonlyArray<{ shape: ReadonlyArray<number>; url: string | null }>;
  channels: ReadonlyArray<Pick<PixelSourceChannel, "selection" | "color" | "visible" | "contrastLimits">>;
};

/** The user's choices on the card. */
export interface JobChoices {
  box: Box;
  timepoints: ReadonlyArray<number>;
  fps: number;
}

/** Why no video can be made of what is on screen, in words for the card, or null when one can. */
export function jobProblem(image: JobImage, box: Box | null, timepoints: ReadonlyArray<number>): string | null {
  if (image.levels.some(({ url }) => url === null)) {
    return "A video can't be made from this image.";
  }
  if (!image.channels.some(({ visible }) => visible)) {
    return "Turn on at least one channel.";
  }
  if (timepoints.length < MIN_FRAMES) {
    return `Choose at least ${MIN_FRAMES} timepoints.`;
  }
  if (box === null) {
    return "Choose an area first.";
  }

  return sizeProblem(planOutput(box, levelSizes(image)));
}

/**
 * A channel's selection in one of the image's levels. A level can have fewer planes than the full
 * resolution image, whose Z the selection holds.
 */
export function selectionInLevel(
  image: Pick<JobImage, "axisLabels" | "levels">,
  selection: ReadonlyArray<number>,
  level: number,
): number[] {
  const zAxis = image.axisLabels.indexOf("z");
  const { shape } = image.levels[level];

  return selection.map((index, axis) =>
    axis === zAxis ? Math.floor((index * shape[axis]) / image.levels[0].shape[axis]) : index,
  );
}

/** The job for the image on screen and the card's choices. Only for when `jobProblem` finds none. */
export function buildJob(image: JobImage, sourceUrl: string | null, choices: JobChoices): TimelapseJob {
  const { box, timepoints, fps } = choices;
  const plan = planOutput(box, levelSizes(image));
  const level = image.levels[plan.level];
  if (level.url === null) {
    throw new Error("The image has no address to read it from.");
  }

  return {
    version: 1,
    levelUrl: level.url,
    axisLabels: [...image.axisLabels],
    frames: timepoints.map((t) => ({ t })),
    box: plan.box,
    scale: plan.scale,
    width: plan.width,
    height: plan.height,
    channels: image.channels
      .filter(({ visible }) => visible)
      .map(({ selection, color, contrastLimits }) => ({
        selection: selectionInLevel(image, selection, plan.level),
        color: [...color],
        contrastLimits: [...contrastLimits],
      })),
    opacity: shownOpacity(image.opacity, image.levels.length),
    fps,
    bitrate: videoBitrate(plan.width, plan.height, fps),
    fileName: videoFileName(sourceUrl, timepoints),
  };
}

/** The video's file name. The image's name and the first and last timepoints. The name comes from
 * the url's path alone, as its query can hold an access token. From the `.zarr` folder on when
 * there is one, so that a field of view keeps its plate's name.
 */
export function videoFileName(sourceUrl: string | null, timepoints: ReadonlyArray<number>): string {
  const segments = (sourceUrl ?? "").split(/[?#]/)[0].split("/").filter(Boolean);
  const zarr = segments.findIndex((segment) => /\.zarr$/i.test(segment));
  const name = segments
    .slice(zarr === -1 ? -1 : zarr)
    .join("-")
    .replace(/(\.ome)?\.zarr/i, "")
    .replace(/%[0-9a-f]{2}|[^\w.-]/gi, "_");

  return `${name || "image"}_t${timepoints[0]}-${timepoints[timepoints.length - 1]}.mp4`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNumbers(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every((item) => Number.isFinite(item));
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isHttpUrl(value: unknown): boolean {
  return typeof value === "string" && /^https?:\/\//i.test(value) && URL.canParse(value);
}

function isBox(value: unknown): value is Box {
  return (
    isRecord(value) &&
    isIndex(value.x) &&
    isIndex(value.y) &&
    isPositiveInteger(value.width) &&
    isPositiveInteger(value.height)
  );
}

/** The value as a job, or null when it is not one this version of the page can make. */
export function parseJob(value: unknown): TimelapseJob | null {
  if (!isRecord(value) || value.version !== 1) {
    return null;
  }
  const { axisLabels, frames, channels } = value;
  const valid =
    isHttpUrl(value.levelUrl) &&
    Array.isArray(axisLabels) &&
    ["t", "y", "x"].every((axis) => axisLabels.includes(axis)) &&
    Array.isArray(frames) &&
    frames.length >= MIN_FRAMES &&
    frames.every((frame) => isRecord(frame) && isIndex(frame.t)) &&
    isBox(value.box) &&
    [value.scale, value.width, value.height, value.fps, value.bitrate].every(isPositiveInteger) &&
    Array.isArray(channels) &&
    channels.length > 0 &&
    channels.every(
      (channel) =>
        isRecord(channel) &&
        isNumbers(channel.selection, axisLabels.length) &&
        isNumbers(channel.color, 3) &&
        isNumbers(channel.contrastLimits, 2),
    ) &&
    Number.isFinite(value.opacity) &&
    typeof value.fileName === "string";

  return valid ? (value as unknown as TimelapseJob) : null;
}
