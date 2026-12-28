import { Matrix4 } from "math.gl";
import { describe, expect, it } from "vitest";

import { shownOpacity } from "../../src/timelapse/color";
import {
  type JobImage,
  type JobImageLabel,
  type JobLabel,
  buildJob,
  jobProblem,
  parseJob,
  videoFileName,
} from "../../src/timelapse/job";
import type { LabelColor } from "../../src/timelapse/labels";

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
    modelMatrix: new Matrix4(),
    opacity: 0.8,
    labels: [],
    ...overrides,
  };
}

const PALETTE: LabelColor[] = [{ labelValue: 0, rgba: [1, 2, 3, 255] }];
const TABLE: LabelColor[] = [{ labelValue: 7, rgba: [255, 0, 0, 255] }];

/** A label that is on, with the image's own pixels and planes but no channels. */
function label(overrides: Partial<JobImageLabel> = {}): JobImageLabel {
  return {
    axisLabels: ["t", "z", "y", "x"],
    levels: [
      { shape: [20, 6, 4200, 5000], url: `${URL_BASE}/labels/cells/0?token=secret` },
      { shape: [20, 3, 2100, 2500], url: `${URL_BASE}/labels/cells/1?token=secret` },
    ],
    modelMatrix: new Matrix4(),
    selection: [7, 5, 0, 0],
    visible: true,
    opacity: 0.5,
    colors: TABLE,
    ...overrides,
  };
}

/** The one label of a job, for an image with that label. */
function builtLabel(overrides: Partial<JobImageLabel>, box = BOX, modelMatrix = new Matrix4()): JobLabel {
  return buildJob(image({ modelMatrix, labels: [label(overrides)] }), URL_BASE, { ...CHOICES, box }, PALETTE).labels[0];
}

/** Where a position in the frame lies in the pixels of the label's level, not of the area read. */
function placeInLevel({ toArea: [a, b, c, d, e, f], box }: JobLabel, x: number, y: number): [number, number] {
  return [a * x + c * y + e + box.x, b * x + d * y + f + box.y];
}

const LARGE = { x: 0, y: 0, width: 4000, height: 3000 };
const CHOICES = { box: BOX, timepoints: [0, 1, 4], fps: 5 };

describe("buildJob", () => {
  it("copies what is on screen, with the visible channels only", () => {
    expect(buildJob(image(), URL_BASE, CHOICES, PALETTE)).toEqual({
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
      labels: [],
      fps: 5,
      bitrate: 17_280_000,
      fileName: "plate-A-1-0_t0-4.mp4",
    });
  });

  it("reads a large area from the coarser level, at that level's plane", () => {
    const job = buildJob(image(), URL_BASE, { ...CHOICES, box: LARGE }, PALETTE);

    expect(job.levelUrl).toBe(`${URL_BASE}/1?token=secret`);
    expect(job.box).toEqual({ x: 0, y: 0, width: 2000, height: 1500 });
    // Plane 5 of 6 is plane 2 of 3.
    expect(job.channels[0].selection).toEqual([7, 0, 2, 0, 0]);
  });
});

describe("buildJob, for labels", () => {
  it("copies the labels that are on, in order, as they are drawn on screen", () => {
    const labels = [
      label({ colors: undefined }),
      label({ visible: false }),
      label({ levels: [{ shape: [20, 6, 4200, 5000], url: "https://example.com/other/0" }], opacity: 1 }),
    ];

    expect(buildJob(image({ labels }), URL_BASE, CHOICES, PALETTE).labels).toEqual([
      {
        levelUrl: `${URL_BASE}/labels/cells/0?token=secret`,
        axisLabels: ["t", "z", "y", "x"],
        selection: [7, 5, 0, 0],
        box: BOX,
        // The image is enlarged 6 times.
        toArea: [1 / 6, 0, 0, 1 / 6, 0, 0],
        opacity: shownOpacity(0.5, 1),
        colors: PALETTE,
      },
      expect.objectContaining({ levelUrl: "https://example.com/other/0", opacity: 1, colors: TABLE }),
    ]);
  });

  it("finds a label with larger pixels in its place", () => {
    const { box, toArea } = builtLabel({ modelMatrix: new Matrix4().scale([2, 2, 1]) });

    expect(box).toEqual({ x: 50, y: 100, width: 150, height: 100 });
    expect(toArea).toEqual([1 / 12, 0, 0, 1 / 12, 0, 0]);
  });

  it("finds a shifted label in its place", () => {
    const shifted = builtLabel({ modelMatrix: new Matrix4().translate([10.5, 0, 0]) });

    expect(shifted.box).toEqual({ x: 89, y: 200, width: 301, height: 200 });
    expect(placeInLevel(shifted, 0, 0)).toEqual([89.5, 200]);
    expect(placeInLevel(shifted, 1800, 1200)).toEqual([389.5, 400]);
  });

  it("finds a label turned with the image, or against it", () => {
    const turn = new Matrix4().rotateZ(0.3);
    const together = builtLabel({ modelMatrix: turn }, BOX, turn);
    expect(together.box).toEqual(BOX);
    for (const [index, value] of [1 / 6, 0, 0, 1 / 6, 0, 0].entries()) {
      expect(together.toArea[index]).toBeCloseTo(value, 6);
    }

    // The label's x runs down the image and its y to the left, from the image's position (1000, 0).
    const quarter = new Matrix4().translate([1000, 0, 0]).rotateZ(Math.PI / 2);
    const against = builtLabel({ modelMatrix: quarter });
    expect(against.box).toEqual({ x: 200, y: 600, width: 200, height: 300 });
    const [x, y] = placeInLevel(against, 1800, 0);
    expect(x).toBeCloseTo(200, 5);
    expect(y).toBeCloseTo(600, 5);
  });

  it("reads every pixel under the frame when the label is turned a little", () => {
    const turned = builtLabel({ modelMatrix: new Matrix4().translate([100, 0, 0]).rotateZ(Math.PI / 6) });
    const corners = [0, 1800].flatMap((x) => [0, 1200].map((y) => placeInLevel(turned, x, y)));
    const { x, y, width, height } = turned.box;

    // Only its outermost corners touch the sides of the area, so each of the four counts.
    expect(x).toBe(Math.floor(Math.min(...corners.map(([cornerX]) => cornerX))));
    expect(x + width).toBe(Math.ceil(Math.max(...corners.map(([cornerX]) => cornerX))));
    expect(y).toBe(Math.floor(Math.min(...corners.map(([, cornerY]) => cornerY))));
    expect(y + height).toBe(Math.ceil(Math.max(...corners.map(([, cornerY]) => cornerY))));
  });

  it("reads a large area from the label's coarser level, at that level's plane", () => {
    const large = builtLabel({}, LARGE);

    expect(large.levelUrl).toBe(`${URL_BASE}/labels/cells/1?token=secret`);
    expect(large.box).toEqual({ x: 0, y: 0, width: 2000, height: 1500 });
    expect(large.selection).toEqual([7, 2, 0, 0]);
    // The image is read at half its size too, and is not enlarged.
    expect(large.toArea).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it("keeps the label's finest level for an area that just fits, whatever the pixel size", () => {
    const microns = new Matrix4().scale([0.65, 0.65, 1]);
    const fitting = { x: 1001, y: 333, width: 2048, height: 700 };
    const { levelUrl, box } = builtLabel({ modelMatrix: microns }, fitting, microns);

    expect(levelUrl).toMatch(/cells\/0/);
    expect(box).toEqual(fitting);
  });

  it("draws nothing of a label that lies elsewhere", () => {
    const elsewhere = builtLabel({ modelMatrix: new Matrix4().translate([9000, 0, 0]) });
    const { box, toArea } = elsewhere;

    expect(toArea[0] * 1800 + toArea[4]).toBeLessThan(0);
    expect(box).toMatchObject({ x: 0, width: 1 });
  });

  it("passes the label's own colors on as they are, or the palette when there are none", () => {
    expect(builtLabel({}).colors).toBe(TABLE);
    expect(builtLabel({ colors: [] }).colors).toBe(PALETTE);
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
    expect(jobProblem(image({ labels: [label({ levels: noUrl })] }), BOX, [0, 1])).toMatch(/this image/);
    expect(jobProblem(image({ labels: [label({ levels: noUrl, visible: false })] }), BOX, [0, 1])).toBeNull();
  });

  it("refuses an area that is too large even in the coarsest level", () => {
    const area = { x: 0, y: 0, width: 3000, height: 2000 };
    const fullOnly = image().levels.slice(0, 1);

    expect(jobProblem(image({ levels: fullOnly }), area, [0, 1])).toMatch(/too large/);
    expect(jobProblem(image(), area, [0, 1])).toBeNull();
  });

  it("refuses an area too large for a label that has no level small enough", () => {
    const levels = label().levels.slice(0, 1);
    const area = { x: 0, y: 0, width: 2052, height: 100 };

    expect(jobProblem(image({ labels: [label({ levels })] }), area, [0, 1])).toMatch(/too large for a label/);
    expect(jobProblem(image({ labels: [label({ levels, visible: false })] }), area, [0, 1])).toBeNull();
    expect(jobProblem(image({ labels: [label()] }), area, [0, 1])).toBeNull();
    expect(jobProblem(image({ labels: [label({ levels })] }), { ...area, width: 2048 }, [0, 1])).toBeNull();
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
  const job = buildJob(image({ labels: [label()] }), URL_BASE, CHOICES, PALETTE);
  const withLabel = (change: object): object => ({ ...job, labels: [{ ...job.labels[0], ...change }] });

  it("accepts a job as another window receives it", () => {
    expect(parseJob(structuredClone(job))).toEqual(job);
  });

  it("accepts a label color without alpha, which is not used", () => {
    expect(parseJob(withLabel({ colors: [{ labelValue: 1, rgba: [1, 2, 3] }] }))).not.toBeNull();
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
    ["no list of labels", { ...job, labels: undefined }],
    ["a label whose url is not http", withLabel({ levelUrl: "javascript:alert(1)" })],
    ["a label that misses an axis in its selection", withLabel({ selection: [0, 0, 0] })],
    ["a label with no place in the frame", withLabel({ toArea: [1, 0, 0, 1, 0] })],
    ["a label color that is not one", withLabel({ colors: [{ labelValue: 1 }] })],
  ])("refuses %s", (_, value) => {
    expect(parseJob(value)).toBeNull();
  });
});
