import { describe, expect, it } from "vitest";

import { shownOpacity } from "../../src/timelapse/color";
import { type JobImage, buildJob, jobProblem, parseJob, videoFileName } from "../../src/timelapse/job";

const URL_BASE = "https://example.com/plate.zarr/A/1/0";
const BOX = { x: 100, y: 200, width: 300, height: 200 };

/** A 5000 x 4200 image with 6 planes, 3 in its coarser level. The second of its channels is off. */
function image(overrides: Partial<JobImage> = {}): JobImage {
  return {
    axisLabels: ["t", "c", "z", "y", "x"],
    levels: [
      { shape: [20, 3, 6, 4200, 5000], url: `${URL_BASE}/0?token=secret` },
      { shape: [20, 3, 3, 2100, 2500], url: `${URL_BASE}/1?token=secret` },
    ],
    channels: [
      { selection: [7, 0, 5, 0, 0], color: [255, 0, 0], visible: true, contrastLimits: [10, 200] },
      { selection: [7, 1, 5, 0, 0], color: [0, 255, 0], visible: false, contrastLimits: [0, 255] },
      { selection: [7, 2, 5, 0, 0], color: [0, 0, 255], visible: true, contrastLimits: [0, 90] },
    ],
    opacity: 0.8,
    ...overrides,
  };
}

const CHOICES = { box: BOX, timepoints: [0, 1, 4], fps: 5 };

describe("buildJob", () => {
  it("copies what is on screen, with the visible channels only", () => {
    expect(buildJob(image(), URL_BASE, CHOICES)).toEqual({
      version: 1,
      levelUrl: `${URL_BASE}/0?token=secret`,
      axisLabels: ["t", "c", "z", "y", "x"],
      frames: [{ t: 0 }, { t: 1 }, { t: 4 }],
      box: BOX,
      scale: 6,
      width: 1800,
      height: 1200,
      channels: [
        { selection: [7, 0, 5, 0, 0], color: [255, 0, 0], contrastLimits: [10, 200] },
        { selection: [7, 2, 5, 0, 0], color: [0, 0, 255], contrastLimits: [0, 90] },
      ],
      opacity: shownOpacity(0.8, 2),
      fps: 5,
      bitrate: 8_640_000,
      fileName: "plate-A-1-0_t0-4.mp4",
    });
  });

  it("reads a large area from the coarser level, at that level's plane", () => {
    const job = buildJob(image(), URL_BASE, { ...CHOICES, box: { x: 0, y: 0, width: 4000, height: 3000 } });

    expect(job.levelUrl).toBe(`${URL_BASE}/1?token=secret`);
    expect(job.box).toEqual({ x: 0, y: 0, width: 2000, height: 1500 });
    // Plane 5 of 6 is plane 2 of 3.
    expect(job.channels[0].selection).toEqual([7, 0, 2, 0, 0]);
  });
});

describe("jobProblem", () => {
  it("finds none when a video can be made", () => {
    expect(jobProblem(image(), BOX, [0, 1])).toBeNull();
  });

  it("says what is missing", () => {
    const hidden = image().channels.map((channel) => ({ ...channel, visible: false }));
    const noUrl = image().levels.map((level) => ({ ...level, url: null }));

    expect(jobProblem(image(), null, [0, 1])).toMatch(/area/);
    expect(jobProblem(image(), BOX, [3])).toMatch(/at least 2 timepoints/);
    expect(jobProblem(image({ channels: hidden }), BOX, [0, 1])).toMatch(/channel/);
    expect(jobProblem(image({ levels: noUrl }), BOX, [0, 1])).toMatch(/this image/);
  });

  it("refuses an area that is too large even in the coarsest level", () => {
    const area = { x: 0, y: 0, width: 3000, height: 2000 };
    const fullOnly = image().levels.slice(0, 1);

    expect(jobProblem(image({ levels: fullOnly }), area, [0, 1])).toMatch(/too large/);
    expect(jobProblem(image(), area, [0, 1])).toBeNull();
  });

  it("refuses an area too narrow to encode", () => {
    // Read at full resolution and enlarged 4 times, to 2000 x 12.
    expect(jobProblem(image(), { x: 0, y: 0, width: 500, height: 3 }, [0, 1])).toMatch(/too narrow/);
  });
});

describe("videoFileName", () => {
  it.each([
    ["https://example.com/a/image.zarr?token=secret", "image_t2-9.mp4"],
    ["https://example.com/a/image.ome.zarr/", "image_t2-9.mp4"],
    ["https://example.com/a/plate.zarr/C/1/0?token=secret#x", "plate-C-1-0_t2-9.mp4"],
    ["https://example.com/a/my%20image", "my_image_t2-9.mp4"],
    [null, "image_t2-9.mp4"],
  ])("names the video of %s after the image, never its query", (url, name) => {
    expect(videoFileName(url, [2, 5, 9])).toBe(name);
  });
});

describe("parseJob", () => {
  const job = buildJob(image(), URL_BASE, CHOICES);

  it("accepts a job as another window receives it", () => {
    expect(parseJob(structuredClone(job))).toEqual(job);
  });

  it.each([
    ["nothing", undefined],
    ["another version", { ...job, version: 2 }],
    ["a url that is not http", { ...job, levelUrl: "javascript:alert(1)" }],
    ["one frame", { ...job, frames: [{ t: 0 }] }],
    ["a timepoint that is not an index", { ...job, frames: [{ t: 0 }, { t: "1" }] }],
    ["a box with no width", { ...job, box: { ...BOX, width: 0 } }],
    ["no channels", { ...job, channels: [] }],
    ["a selection that misses an axis", { ...job, channels: [{ ...job.channels[0], selection: [0, 0] }] }],
    ["no t axis", { ...job, axisLabels: ["s", "c", "z", "y", "x"] }],
    ["no speed", { ...job, fps: undefined }],
  ])("refuses %s", (_, value) => {
    expect(parseJob(value)).toBeNull();
  });
});
