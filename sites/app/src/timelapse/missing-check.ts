import type { MissingCheckRequest } from "./chunk-check";
import { type JobImage, selectionInLevel } from "./job";
import { MAX_MISSING_FRACTION, MIN_FRAMES, type MissingVerdict } from "./missing";
import { levelSizes } from "./output-size";
import { READ_FAILURES, type ReadFailure } from "./stores";
import { allTimepoints, timepointCount } from "./timepoints";

/** Where the card's check for missing images is. Idle while there is nothing to check. */
export type CheckStatus = "idle" | "checking" | "done" | "failed";

const CHECK_FAILED = "Could not check for missing images.";

/** What the card's check reads, and where. Plain data, with nothing in it that the answer does not depend on. */
export interface CheckPlan extends Omit<MissingCheckRequest, "signal"> {
  url: string;
}

/**
 * The check for the image on screen, or null when no video can be made of it anyway. It covers
 * every timepoint, chosen or not, in the visible channels. An image is either there or not, at every
 * level, so one pixel of the coarsest level tells, and the check costs the same whatever the image's size.
 */
export function planCheck(image: JobImage): CheckPlan | null {
  const timepoints = allTimepoints(timepointCount(image));
  const visible = image.channels.filter((channel) => channel.visible);
  const level = image.levels.length - 1;
  const { url } = image.levels[level];
  if (url === null || visible.length === 0 || timepoints.length < MIN_FRAMES) {
    return null;
  }
  const [width, height] = levelSizes(image)[level];
  // Every timepoint is checked, so the one on screen must not make a difference.
  const tAxis = image.axisLabels.indexOf("t");

  return {
    url,
    box: { x: Math.floor(width / 2), y: Math.floor(height / 2), width: 1, height: 1 },
    selections: visible.map(({ selection }) => selectionInLevel(image, selection, level).with(tAxis, 0)),
    axisLabels: image.axisLabels,
    timepoints,
  };
}

function missingCount({ present, missing }: MissingVerdict): string {
  const total = present.length + missing.length;

  return `${missing.length} of ${total} timepoints ${missing.length === 1 ? "has" : "have"} no image`;
}

/**
 * Why the missing images, or not knowing them, stop a video, in words for the card, or null when
 * they do not. The verdict is on all of the image's timepoints, so choosing others cannot help.
 * `failure` is why the check failed, if it did and that is known.
 */
export function missingProblem(
  status: CheckStatus,
  verdict: MissingVerdict,
  failure: ReadFailure | null,
): string | null {
  if (status === "idle") {
    return null;
  }
  if (status === "checking") {
    return "Checking for missing images...";
  }
  if (status === "failed") {
    return failure ? `${CHECK_FAILED} ${READ_FAILURES[failure]}` : CHECK_FAILED;
  }

  switch (verdict.refusal) {
    case "too-few-frames":
      return `Fewer than ${MIN_FRAMES} timepoints have an image.`;
    case "too-many-missing":
      return `${missingCount(verdict)}. Videos need at least ${100 * (1 - MAX_MISSING_FRACTION)}% of timepoints.`;
    default:
      return null;
  }
}

/** The timepoints with no image, in words for the card. Null when there are none, or when `missingProblem` tells. */
export function missingNote(verdict: MissingVerdict): string | null {
  return verdict.missing.length === 0 || verdict.refusal
    ? null
    : `${missingCount(verdict)}: ${verdict.missing.join(", ")}.`;
}
