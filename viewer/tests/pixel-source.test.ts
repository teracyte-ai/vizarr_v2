import { unstable_createStore as createStore } from "jotai";
import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import type { ZarrPixelSource } from "../src/ZarrPixelSource";
import { initLayerStateFromSource } from "../src/io";
import type { MultiscaleImageLayerProps } from "../src/layers/viv-layers";
import {
  type LayerState,
  type SourceData,
  currentPixelSourceAtom,
  describePixelSource,
  layerFamilyAtom,
  showSourcesAtom,
} from "../src/state";
import { assert } from "../src/utils";

// Only what describePixelSource passes through; it never reads the levels itself.
const levels = [{ shape: [1, 3, 5, 512, 512] }, { shape: [1, 3, 5, 256, 256] }] as unknown as ZarrPixelSource[];

const fieldOfView = {
  loader: levels,
  model_matrix: new Matrix4().scale([2.74, 2.74, 1]),
  axis_labels: ["t", "c", "z", "y", "x"],
  channel_axis: 1,
  names: ["DAPI", "GFP", "mCherry"],
};

// Two channels on screen, mCherry listed before DAPI, both at z 3 and t 0.
const layerProps = {
  selections: [
    [0, 2, 3, 0, 0],
    [0, 0, 3, 0, 0],
  ],
  colors: [
    [255, 0, 0],
    [0, 0, 255],
  ] as [number, number, number][],
  channelsVisible: [true, false],
  contrastLimits: [
    [10, 200],
    [0, 255],
  ] as [number, number][],
  opacity: 0.8,
};

test("Channels are named by the channel they show, not by their place in the panel", () => {
  expect(describePixelSource(fieldOfView, layerProps)?.channels).toEqual([
    { selection: [0, 2, 3, 0, 0], name: "mCherry", color: [255, 0, 0], visible: true, contrastLimits: [10, 200] },
    { selection: [0, 0, 3, 0, 0], name: "DAPI", color: [0, 0, 255], visible: false, contrastLimits: [0, 255] },
  ]);
});

test("The levels, matrix and axes are the image's own", () => {
  const info = describePixelSource(fieldOfView, layerProps);
  expect(info?.levels).toBe(levels);
  expect(info?.modelMatrix).toBe(fieldOfView.model_matrix);
  expect(info?.axisLabels).toEqual(["t", "c", "z", "y", "x"]);
});

test("The opacity is the image's, as the panel sets it", () => {
  expect(describePixelSource(fieldOfView, layerProps)?.opacity).toBe(0.8);
});

test("An image without a channel axis has the one channel the file names", () => {
  const single = { ...fieldOfView, axis_labels: ["y", "x"], channel_axis: null, names: ["channel_0"] };
  const info = describePixelSource(single, {
    selections: [[0, 0]],
    colors: [[255, 255, 255]],
    channelsVisible: [true],
    contrastLimits: [[0, 255]],
    opacity: 1,
  });
  expect(info?.channels.map((channel) => channel.name)).toEqual(["channel_0"]);
});

test("A grid has no single image to read", () => {
  expect(describePixelSource({ ...fieldOfView, loaders: [] }, layerProps)).toBeNull();
});

// An image with two label layers, built the way the viewer builds them when the image
// loads, so the selection rule under test is the viewer's own.
const imageLevels = [
  { shape: [10, 3, 5, 512, 512], labels: ["t", "c", "z", "y", "x"] },
  { shape: [10, 3, 5, 256, 256], labels: ["t", "c", "z", "y", "x"] },
] as unknown as ZarrPixelSource[];
// One channel and every timepoint.
const cellLevels = [
  { shape: [10, 1, 5, 512, 512], labels: ["t", "c", "z", "y", "x"] },
  { shape: [10, 1, 5, 256, 256], labels: ["t", "c", "z", "y", "x"] },
] as unknown as ZarrPixelSource[];
// No channel axis, and one timepoint for the whole series.
const nucleusLevels = [
  { shape: [1, 5, 512, 512], labels: ["t", "z", "y", "x"] },
  { shape: [1, 5, 256, 256], labels: ["t", "z", "y", "x"] },
] as unknown as ZarrPixelSource[];
const cellColors = [
  { labelValue: 1, rgba: [255, 0, 0, 255] },
  { labelValue: 2, rgba: [0, 255, 0, 255] },
] as const;
const labelledImage = {
  id: "labelled",
  loader: imageLevels,
  model_matrix: new Matrix4().scale([2.74, 2.74, 1]),
  axis_labels: ["t", "c", "z", "y", "x"],
  channel_axis: 1,
  names: ["DAPI", "GFP", "mCherry"],
  colors: ["FF0000", "00FF00", "0000FF"],
  contrast_limits: [
    [0, 255],
    [0, 255],
    [0, 255],
  ] as [number, number][],
  visibilities: [true, false, false],
  defaults: { selection: [0, 0, 0, 0, 0], colormap: "", opacity: 1 },
  labels: [
    { name: "cells", loader: cellLevels, modelMatrix: new Matrix4().scale([2.74, 2.74, 1]), colors: cellColors },
    { name: "nuclei", loader: nucleusLevels, modelMatrix: new Matrix4().scale([5.48, 5.48, 1]) },
  ],
};

/** The labelled image's layer state with T at 4 and Z at 3, as the sliders would set them. */
function labelledState(): LayerState {
  const state = initLayerStateFromSource(labelledImage);
  return {
    ...state,
    layerProps: { ...state.layerProps, selections: [[4, 0, 3, 0, 0]] },
  } as LayerState;
}

function describeLabelled(state: LayerState) {
  return describePixelSource(labelledImage, state.layerProps as MultiscaleImageLayerProps, state.labels);
}

test("Every label layer is listed in drawing order, each with its own pyramid", () => {
  const labels = describeLabelled(labelledState())?.labels;
  expect(labels?.map((label) => label.name)).toEqual(["cells", "nuclei"]);
  expect(labels?.[0].levels).toBe(cellLevels);
  expect(labels?.[1].levels).toBe(nucleusLevels);
  expect(labels?.[1].modelMatrix).toBe(labelledImage.labels[1].modelMatrix);
  expect(labels?.[1].axisLabels).toEqual(["t", "z", "y", "x"]);
});

test("A label is read at the image's T and Z, and at 0 on an axis it has one of", () => {
  const labels = describeLabelled(labelledState())?.labels;
  expect(labels?.[0].selection).toEqual([4, 0, 3, 0, 0]);
  expect(labels?.[1].selection).toEqual([0, 3, 0, 0]);
});

test("A label's visibility and opacity are the panel's", () => {
  const state = labelledState();
  assert(state.labels);
  const changed = {
    ...state,
    labels: [
      { ...state.labels[0], layerProps: { ...state.labels[0].layerProps, opacity: 0.3 } },
      { ...state.labels[1], on: true },
    ],
  };
  expect(describeLabelled(changed)?.labels.map(({ visible, opacity }) => ({ visible, opacity }))).toEqual([
    { visible: false, opacity: 0.3 },
    { visible: true, opacity: 0.5 },
  ]);
});

test("A label's colors are its own table, or none where the default palette applies", () => {
  const labels = describeLabelled(labelledState())?.labels;
  expect(labels?.[0].colors).toBe(cellColors);
  expect(labels?.[1].colors).toBeUndefined();
});

test("An image without label layers lists none", () => {
  expect(describePixelSource(fieldOfView, layerProps)?.labels).toEqual([]);
});

test("With every channel removed there is no T or Z to read a label at, so none is listed", () => {
  const state = labelledState();
  const emptied = { ...state, layerProps: { ...state.layerProps, selections: [] } } as LayerState;
  expect(describeLabelled(emptied)?.labels).toEqual([]);
});

test("A plugin is given the labels of the image on screen, as the panel has them", () => {
  const store = createStore();
  const shown = labelledImage as unknown as SourceData & { id: string };
  store.set(showSourcesAtom, [shown]);
  const layerState = layerFamilyAtom(shown);
  store.set(layerState, (prev) => {
    assert(prev.labels);
    return { ...prev, labels: [prev.labels[0], { ...prev.labels[1], on: true }] };
  });
  expect(store.get(currentPixelSourceAtom)?.labels.map(({ name, visible }) => ({ name, visible }))).toEqual([
    { name: "cells", visible: false },
    { name: "nuclei", visible: true },
  ]);
});
