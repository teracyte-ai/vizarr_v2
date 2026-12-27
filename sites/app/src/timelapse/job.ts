import type { PixelSourceChannel, PixelSourceInfo, PixelSourceLabel } from "@biongff/vizarr";
import { type Point, imagePointLocator } from "../shared";
import { type Box, boxFromDrag } from "./box";
import { shownOpacity } from "./color";
import { videoBitrate } from "./encoder-config";
import type { LabelColor, ToArea } from "./labels";
import { MIN_FRAMES } from "./missing";
import { MAX_LONG_SIDE, type OutputPlan, levelSizes, planOutput, sizeProblem } from "./output-size";

/** One channel of the video, as it was on screen when the job was made. */
export interface JobChannel {
  /** An index for every axis of the level that is read. Its t is replaced by each frame's. */
  selection: number[];
  color: [number, number, number];
  contrastLimits: [min: number, max: number];
}

/** One label layer of the video, as it was on screen when the job was made. */
export interface JobLabel {
  /** Where the label's level that is read lives. Like the image's, it is never shown. */
  levelUrl: string;
  axisLabels: string[];
  /** An index for every axis of that level. Its t is replaced by each frame's. */
  selection: number[];
  /** The part of that level to read, in its own pixels. */
  box: Box;
  /** Where a pixel of the frame lies in that part. */
  toArea: ToArea;
  opacity: number;
  colors: ReadonlyArray<LabelColor>;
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
  /** In the order they are drawn over the image. */
  labels: JobLabel[];
  fps: number;
  bitrate: number;
  fileName: string;
}

/** The resolution levels of an image or a label, full resolution first. */
type Levels = ReadonlyArray<{ shape: ReadonlyArray<number>; url: string | null }>;

/** What a job reads from one of the viewer's label layers. */
export type JobImageLabel = Pick<
  PixelSourceLabel,
  "axisLabels" | "modelMatrix" | "selection" | "visible" | "opacity" | "colors"
> & { levels: Levels };

/** What a job reads from the viewer's pixel source. */
export type JobImage = Pick<PixelSourceInfo, "axisLabels" | "modelMatrix" | "opacity"> & {
  levels: Levels;
  channels: ReadonlyArray<Pick<PixelSourceChannel, "selection" | "color" | "visible" | "contrastLimits">>;
  labels: ReadonlyArray<JobImageLabel>;
};

/** The user's choices on the card. */
export interface JobChoices {
  box: Box;
  timepoints: ReadonlyArray<number>;
  fps: number;
}

/** Why no video can be made of what is on screen, in words for the card, or null when one can. */
export function jobProblem(image: JobImage, box: Box | null, timepoints: ReadonlyArray<number>): string | null {
  const labels = image.labels.filter(({ visible }) => visible);
  if ([image, ...labels].some(({ levels }) => levels.some(({ url }) => url === null))) {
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

  const plan = planOutput(box, levelSizes(image));
  const tooLarge = labels.some((label) => {
    const { width, height } = placeLabel(image, label, plan).box;

    return Math.max(width, height) > MAX_LONG_SIDE;
  });

  return (
    sizeProblem(plan) ??
    (tooLarge ? "This area is too large for a label that is on. Draw a smaller one, or turn the label off." : null)
  );
}

/**
 * A channel's selection in one of the image's levels, or a label's in one of its own. A level can
 * have fewer planes than the full resolution image, whose Z the selection holds.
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

/** The position to a millionth of a pixel, without the noise that going through the world adds. */
function withoutNoise(position: number): number {
  return Math.round(position * 1e6) / 1e6;
}

/**
 * Which of a label's levels is read, which part of it, and where the frame lies in that part. A label has
 * its own levels and its own place in the world, so the frame is followed through the world into
 * the label's pixels.
 */
function placeLabel(
  image: JobImage,
  label: JobImageLabel,
  plan: OutputPlan,
): Pick<JobLabel, "box" | "toArea"> & { level: number } {
  const imageSizes = levelSizes(image);
  const [scaleX, scaleY] = [0, 1].map((side) => imageSizes[0][side] / imageSizes[plan.level][side]);
  const toLabelPixel = imagePointLocator(label);
  const locate = (x: number, y: number): Point => {
    const [worldX, worldY] = image.modelMatrix.transformAsPoint([
      (plan.box.x + x / plan.scale) * scaleX,
      (plan.box.y + y / plan.scale) * scaleY,
      0,
    ]);
    const [labelX, labelY] = toLabelPixel([worldX, worldY]);

    return [withoutNoise(labelX), withoutNoise(labelY)];
  };

  const { width, height } = plan;
  const corners = [locate(0, 0), locate(width, 0), locate(0, height), locate(width, height)];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const sizes = levelSizes(label);
  const area = boxFromDrag([Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], sizes[0]);
  const { level, box } = planOutput(area, sizes);
  const [origin, right, down] = corners.map(([x, y]) => [
    (x * sizes[level][0]) / sizes[0][0] - box.x,
    (y * sizes[level][1]) / sizes[0][1] - box.y,
  ]);

  return {
    level,
    box,
    toArea: [
      (right[0] - origin[0]) / width,
      (right[1] - origin[1]) / width,
      (down[0] - origin[0]) / height,
      (down[1] - origin[1]) / height,
      origin[0],
      origin[1],
    ],
  };
}

/** A label as the job draws it. */
function jobLabel(
  image: JobImage,
  label: JobImageLabel,
  plan: OutputPlan,
  palette: ReadonlyArray<LabelColor>,
): JobLabel {
  const { level, box, toArea } = placeLabel(image, label, plan);
  const { url } = label.levels[level];
  if (url === null) {
    throw new Error("The label has no address to read it from.");
  }

  return {
    levelUrl: url,
    axisLabels: [...label.axisLabels],
    selection: selectionInLevel(label, label.selection, level),
    box,
    toArea,
    opacity: shownOpacity(label.opacity, 1),
    colors: label.colors?.length ? label.colors : palette,
  };
}

/** The job for the image on screen and the card's choices. Only for when `jobProblem` finds none.
 * The palette is for the labels without colors of their own.
 */
export function buildJob(
  image: JobImage,
  sourceUrl: string | null,
  choices: JobChoices,
  palette: ReadonlyArray<LabelColor>,
): TimelapseJob {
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
    labels: image.labels.filter(({ visible }) => visible).map((label) => jobLabel(image, label, plan, palette)),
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

function hasAxes(value: unknown, axes: string[]): value is string[] {
  return Array.isArray(value) && axes.every((axis) => value.includes(axis));
}

/** Alpha is not used, and some files leave it out. */
function isLabelColor(value: unknown): value is LabelColor {
  return (
    isRecord(value) &&
    Number.isFinite(value.labelValue) &&
    Array.isArray(value.rgba) &&
    isNumbers(value.rgba.slice(0, 3), 3)
  );
}

function isLabel(value: unknown): value is JobLabel {
  return (
    isRecord(value) &&
    isHttpUrl(value.levelUrl) &&
    hasAxes(value.axisLabels, ["y", "x"]) &&
    isNumbers(value.selection, value.axisLabels.length) &&
    isBox(value.box) &&
    isNumbers(value.toArea, 6) &&
    Number.isFinite(value.opacity) &&
    Array.isArray(value.colors) &&
    value.colors.every(isLabelColor)
  );
}

/** The value as a job, or null when it is not one this version of the page can make. */
export function parseJob(value: unknown): TimelapseJob | null {
  if (!isRecord(value) || value.version !== 1) {
    return null;
  }
  const { axisLabels, frames, channels, labels } = value;
  const valid =
    isHttpUrl(value.levelUrl) &&
    hasAxes(axisLabels, ["t", "y", "x"]) &&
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
    Array.isArray(labels) &&
    labels.every(isLabel) &&
    typeof value.fileName === "string";

  return valid ? (value as unknown as TimelapseJob) : null;
}
