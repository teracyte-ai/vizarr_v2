import { Matrix4 } from "math.gl";
import { describe, expect, it } from "vitest";

import { findMissingTimepoints } from "../../src/timelapse/chunk-check";
import type { JobImage } from "../../src/timelapse/job";
import { judgeMissing } from "../../src/timelapse/missing";
import { missingNote, missingProblem, planCheck } from "../../src/timelapse/missing-check";
import { allTimepoints } from "../../src/timelapse/timepoints";
import { MemoryZarr } from "./memory-zarr";

const URL_BASE = "https://example.com/plate.zarr/A/1/0";

type Channel = JobImage["channels"][number];

/** A 5000 x 4200 image with 6 planes, 3 in its coarser level. The second of its channels is off. */
function image(overrides: Partial<JobImage> = {}): JobImage {
  return {
    axisLabels: ["t", "c", "z", "y", "x"],
    levels: [
      { shape: [4, 3, 6, 4200, 5000], url: `${URL_BASE}/0?token=secret` },
      { shape: [4, 3, 3, 1050, 1250], url: `${URL_BASE}/1?token=secret` },
    ],
    channels: [
      { selection: [2, 0, 5, 0, 0], color: [255, 0, 0], visible: true, contrastLimits: [10, 200] },
      { selection: [2, 1, 5, 0, 0], color: [0, 255, 0], visible: false, contrastLimits: [0, 255] },
      { selection: [2, 2, 5, 0, 0], color: [0, 0, 255], visible: true, contrastLimits: [0, 90] },
    ],
    modelMatrix: new Matrix4(),
    opacity: 0.8,
    labels: [],
    ...overrides,
  };
}

/** The image after a change to every one of its channels. */
function withChannels(change: (channel: Channel) => Partial<Channel>): JobImage {
  return image({ channels: image().channels.map((channel) => ({ ...channel, ...change(channel) })) });
}

describe("planCheck", () => {
  it("reads one pixel of the coarsest level, in the visible channels, at every timepoint", () => {
    expect(planCheck(image())).toEqual({
      url: `${URL_BASE}/1?token=secret`,
      box: { x: 625, y: 525, width: 1, height: 1 },
      // Plane 5 of 6 is plane 2 of 3.
      selections: [
        [0, 0, 2, 0, 0],
        [0, 2, 2, 0, 0],
      ],
      axisLabels: ["t", "c", "z", "y", "x"],
      timepoints: [0, 1, 2, 3],
    });
  });

  it("asks for one piece per timepoint and channel, however many pieces the level has", async () => {
    const plan = planCheck(image());
    const missing = [[1, 2, 2, 2, 2]];
    const store = new MemoryZarr({ shape: [4, 3, 3, 1050, 1250], chunks: [1, 1, 1, 256, 256], missing });
    if (plan === null) {
      throw new Error("There is nothing to check");
    }

    expect(await findMissingTimepoints(store, plan)).toEqual(new Set([1]));
    expect(store.requests.filter(({ range }) => range)).toHaveLength(4 * 2);
  });

  it("stays the same when only the timepoint, the contrast, the colors or the opacity change", () => {
    const changed = withChannels(({ selection: [, ...rest] }) => ({
      selection: [3, ...rest],
      color: [1, 2, 3],
      contrastLimits: [5, 6],
    }));

    expect(planCheck({ ...changed, opacity: 0.1 })).toEqual(planCheck(image()));
  });

  it("changes with the visible channels and the plane", () => {
    const plan = planCheck(image());

    expect(planCheck(withChannels(() => ({ visible: true })))).not.toEqual(plan);
    expect(planCheck(withChannels(({ selection: [t, c, , y, x] }) => ({ selection: [t, c, 0, y, x] })))).not.toEqual(
      plan,
    );
  });

  it("has nothing to check when no video can be made of the image anyway", () => {
    const noUrl = image().levels.map((level) => ({ ...level, url: null }));
    const oneTimepoint = image().levels.map((level) => ({ ...level, shape: [1, ...level.shape.slice(1)] }));

    expect(planCheck(withChannels(() => ({ visible: false })))).toBeNull();
    expect(planCheck(image({ levels: noUrl }))).toBeNull();
    expect(planCheck(image({ levels: oneTimepoint }))).toBeNull();
  });
});

describe("missingProblem", () => {
  const judge = (count: number, missing: number[]) => judgeMissing(allTimepoints(count), new Set(missing));

  it("finds none when enough timepoints have an image, or when there is nothing to check", () => {
    expect(missingProblem("done", judge(20, [3, 7, 8, 15]), null)).toBeNull();
    expect(missingProblem("idle", judge(20, []), null)).toBeNull();
  });

  it("holds the video back until the check has an answer", () => {
    expect(missingProblem("checking", judge(20, []), null)).toMatch(/Checking/);
    expect(missingProblem("failed", judge(20, []), null)).toBe("Could not check for missing images.");
  });

  it("says why the check failed, when that is known", () => {
    expect(missingProblem("failed", judge(20, []), "refused")).toBe(
      "Could not check for missing images. Access to this image has expired or was refused. Open the image again.",
    );
    expect(missingProblem("failed", judge(20, []), "unreachable")).toBe(
      "Could not check for missing images. The image could not be reached. Check your connection.",
    );
  });

  it("says so when too many timepoints have no image", () => {
    expect(missingProblem("done", judge(20, [0, 1, 2, 3, 4, 5]), null)).toBe(
      "6 of 20 timepoints have no image. Videos need at least 75% of timepoints.",
    );
  });

  it("says so when hardly any timepoint has an image", () => {
    expect(missingProblem("done", judge(3, [0, 1]), null)).toBe("Fewer than 2 timepoints have an image.");
  });
});

describe("missingNote", () => {
  const note = (count: number, missing: number[]) => missingNote(judgeMissing(allTimepoints(count), new Set(missing)));

  it("lists the timepoints with no image", () => {
    expect(note(20, [15, 3, 8, 7])).toBe("4 of 20 timepoints have no image: 3, 7, 8, 15.");
    expect(note(20, [3])).toBe("1 of 20 timepoints has no image: 3.");
  });

  it("is empty when none is missing, or when that is already the reason no video can be made", () => {
    expect(note(20, [])).toBeNull();
    expect(note(20, [0, 1, 2, 3, 4, 5])).toBeNull();
  });
});
