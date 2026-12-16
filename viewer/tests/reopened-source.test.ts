import { unstable_createStore as createStore } from "jotai";
import { Matrix4 } from "math.gl";
import { expect, test } from "vitest";
import type { ZarrPixelSource } from "../src/ZarrPixelSource";
import { type SourceData, layerAtoms, showSourcesAtom } from "../src/state";

/** A loaded image, with only what building its layer needs. */
function loadedImage(id: string): SourceData & { id: string } {
  return {
    id,
    loader: [{} as ZarrPixelSource],
    channel_axis: null,
    colors: ["#ffffff"],
    names: ["BF"],
    contrast_limits: [[0, 255]],
    visibilities: [true],
    defaults: { selection: [0, 0], colormap: "", opacity: 1 },
    model_matrix: new Matrix4(),
    axis_labels: ["y", "x"],
  };
}

test("An image shown again gets a new layer, since deck.gl cannot reuse a finalized one", () => {
  const store = createStore();
  const show = (id: string) => {
    store.set(showSourcesAtom, [loadedImage(id)]);
    return store.get(layerAtoms)?.[0];
  };

  const first = show("plate");
  show("well");
  const again = show("plate");

  expect(first?.id).toBe("plate");
  expect(again?.id).toBe("plate");
  expect(again === first).toBe(false);
});
