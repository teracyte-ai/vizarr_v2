import { unstable_createStore as createStore } from "jotai";
import { Matrix4 } from "math.gl";
import { describe, expect, test, vi } from "vitest";
import type { ZarrPixelSource } from "../src/ZarrPixelSource";
import type { ImageRequest } from "../src/image-request";
import {
  type LayerState,
  type SourceData,
  axisListenerAtom,
  failLoadAtom,
  keepShownAtom,
  layerFamilyAtom,
  loadInfoAtom,
  loadRetryAtom,
  navigateIntoAtom,
  prepareImageAtom,
  selectPlaneAtom,
  setAcquisitionAtom,
  showSourcesAtom,
  sourceErrorAtom,
  sourceInfoAtom,
  startLoadAtom,
  userAxisChangeAtom,
  viewStateAtom,
} from "../src/state";
import { startFixtureServer } from "./fixture-server";

type Image = SourceData & { id: string };

interface ImageOptions {
  channels?: string[];
  /** Timepoints, z planes, height and width. */
  shape?: [t: number, z: number, y: number, x: number];
  /** The file's own default timepoint and z plane. */
  defaults?: [t: number, z: number];
}

const urlOf = (name: string): string => `https://example.com/${name}.zarr`;

/** A loaded image as `loadSources` returns one, with only what layer state is built from. */
function image(name: string, options: ImageOptions = {}): Image {
  const { channels = ["DAPI", "GFP"], shape = [5, 4, 512, 512], defaults = [0, 0] } = options;
  const [t, z, y, x] = shape;
  return {
    id: name,
    config: { source: urlOf(name) },
    loader: [{ shape: [t, channels.length, z, y, x] } as unknown as ZarrPixelSource],
    channel_axis: 1,
    colors: channels.map(() => "#ffffff"),
    names: channels,
    contrast_limits: channels.map(() => [0, 255] as [number, number]),
    visibilities: channels.map(() => true),
    defaults: { selection: [defaults[0], 0, defaults[1], 0, 0], colormap: "", opacity: 1 },
    model_matrix: new Matrix4(),
    axis_labels: ["t", "c", "z", "y", "x"],
  };
}

const keepAll: ImageRequest = { viewState: "keep", channels: "keep", t: "keep", z: "keep" };

type Store = ReturnType<typeof createStore>;

function propsOf(store: Store, shown: Image): LayerState["layerProps"] {
  return (store.get(layerFamilyAtom(shown)) as LayerState).layerProps;
}

function shownFirst(store: Store) {
  return (store.get(sourceInfoAtom) as Image[])[0];
}

function edit(store: Store, shown: Image, change: (props: LayerState["layerProps"]) => object): void {
  store.set(layerFamilyAtom(shown), (state) => ({
    ...state,
    layerProps: { ...state.layerProps, ...change(state.layerProps) },
  }));
}

/** What the channels panel would list: each channel's name, settings, t and z. */
function channelsOf(store: Store, shown: Image) {
  const props = propsOf(store, shown);
  return props.selections.map((selection, i) => ({
    name: shown.names[selection[1]],
    limits: props.contrastLimits[i],
    visible: props.channelsVisible[i],
    color: props.colors[i],
    t: selection[0],
    z: selection[2],
  }));
}

/** Show `next` the way a host's request does: Say how to open it, then let its load finish. */
function swap(store: Store, next: Image, request: ImageRequest): void {
  store.set(prepareImageAtom, { url: urlOf(next.id), request: request });
  store.set(showSourcesAtom, [next]);
}

describe("Channel settings", () => {
  test("Kept settings are in place when the image appears, matched by channel name", () => {
    const store = createStore();
    const first = image("kept-a", { channels: ["DAPI", "GFP"] });
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({
      contrastLimits: [
        [20, 120],
        [5, 50],
      ],
      channelsVisible: [false, true],
      colors: [
        [1, 2, 3],
        [4, 5, 6],
      ],
    }));

    const next = image("kept-b", { channels: ["GFP", "DAPI"] });
    swap(store, next, keepAll);

    expect(channelsOf(store, next)).toEqual([
      { name: "DAPI", limits: [20, 120], visible: false, color: [1, 2, 3], t: 0, z: 0 },
      { name: "GFP", limits: [5, 50], visible: true, color: [4, 5, 6], t: 0, z: 0 },
    ]);
    expect(store.get(loadInfoAtom)).toEqual({
      source: urlOf("kept-b"),
      status: "loaded",
      kept: ["viewState", "channels", "t", "z"],
      reset: [],
    });
  });

  test("A removed channel stays removed, and one the image adds keeps the file's settings", () => {
    const store = createStore();
    const first = image("removed-a", { channels: ["DAPI", "GFP"] });
    store.set(showSourcesAtom, [first]);
    edit(store, first, (props) => ({
      selections: props.selections.slice(1),
      colors: props.colors.slice(1),
      contrastLimits: [[5, 50]],
      contrastLimitsRange: props.contrastLimitsRange.slice(1),
      channelsVisible: [true],
    }));

    const next = image("removed-b", { channels: ["DAPI", "GFP", "RFP"] });
    swap(store, next, keepAll);

    expect(channelsOf(store, next).map((channel) => [channel.name, channel.limits])).toEqual([
      ["GFP", [5, 50]],
      ["RFP", [0, 255]],
    ]);
  });

  test("Channels sharing a name are matched in order", () => {
    const store = createStore();
    const first = image("twice-a", { channels: ["BF", "BF"] });
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({
      contrastLimits: [
        [1, 10],
        [2, 20],
      ],
    }));

    const next = image("twice-b", { channels: ["BF", "BF"] });
    swap(store, next, keepAll);

    expect(channelsOf(store, next).map((channel) => channel.limits)).toEqual([
      [1, 10],
      [2, 20],
    ]);
  });

  test("With no channel in common the file's settings are used, and reported as reset", () => {
    const store = createStore();
    const first = image("other-a", { channels: ["DAPI"] });
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({ contrastLimits: [[20, 120]] }));

    const next = image("other-b", { channels: ["BF"] });
    swap(store, next, keepAll);

    expect(channelsOf(store, next).map((channel) => channel.limits)).toEqual([[0, 255]]);
    expect(store.get(loadInfoAtom)?.reset).toEqual(["channels"]);
  });

  test("The image's opacity is kept with the channels, and reset with them", () => {
    const store = createStore();
    const first = image("opacity-a");
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({ opacity: 0.4 }));

    const kept = image("opacity-b");
    swap(store, kept, keepAll);
    expect(propsOf(store, kept).opacity).toBe(0.4);

    const reset = image("opacity-c");
    swap(store, reset, { ...keepAll, channels: "reset" });
    expect(propsOf(store, reset).opacity).toBe(1);
  });

  test("The slider's range widens to hold a kept contrast", () => {
    const store = createStore();
    const first = image("range-a", { channels: ["DAPI"] });
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({ contrastLimits: [[100, 4000]] }));

    const next = image("range-b", { channels: ["DAPI"] });
    swap(store, next, keepAll);

    expect(propsOf(store, next).contrastLimitsRange).toEqual([[0, 4000]]);
  });
});

describe("Timepoint and z plane", () => {
  function shownAt(store: Store, name: string, t: number, z: number): void {
    const first = image(name);
    store.set(showSourcesAtom, [first]);
    edit(store, first, (props) => ({
      selections: props.selections.map((selection) => [t, selection[1], z, 0, 0]),
    }));
  }

  const planeOf = (store: Store, shown: Image) => {
    const [first] = channelsOf(store, shown);
    return [first.t, first.z];
  };

  test("A number is applied, and keep carries the plane on screen", () => {
    const store = createStore();
    shownAt(store, "plane-a", 1, 2);

    const next = image("plane-b");
    swap(store, next, { t: 3, z: "keep" });

    expect(planeOf(store, next)).toEqual([3, 2]);
    expect(store.get(loadInfoAtom)?.kept).toEqual(["t", "z"]);
  });

  test("A plane beyond the new image's range becomes 0, and is reported as reset", () => {
    const store = createStore();
    shownAt(store, "beyond-a", 1, 3);

    const next = image("beyond-b", { shape: [2, 2, 512, 512], defaults: [1, 1] });
    swap(store, next, { t: 9, z: "keep" });

    expect(planeOf(store, next)).toEqual([0, 0]);
    expect(store.get(loadInfoAtom)?.reset).toEqual(["viewState", "channels", "t", "z"]);
  });

  test("Reset, and leaving it out, open on the file's own plane", () => {
    const store = createStore();
    shownAt(store, "default-a", 1, 1);

    const next = image("default-b", { defaults: [2, 3] });
    swap(store, next, { t: "reset" });

    expect(planeOf(store, next)).toEqual([2, 3]);
  });

  test("A plane the user changed while the image was loading wins over the request", () => {
    const store = createStore();
    shownAt(store, "user-a", 1, 0);
    const heard: [string, number][] = [];
    store.set(axisListenerAtom, { onChange: (axis, value) => heard.push([axis, value]) });

    store.set(prepareImageAtom, { url: urlOf("user-b"), request: { t: 2, z: "keep" } });
    const first = shownFirst(store);
    edit(store, first, (props) => ({ selections: props.selections.map((s) => [4, s[1], 0, 0, 0]) }));
    store.set(userAxisChangeAtom, { axis: "t", from: 1, to: 4 });
    const next = image("user-b");
    store.set(showSourcesAtom, [next]);

    expect(planeOf(store, next)).toEqual([4, 0]);
    expect(heard).toEqual([["t", 4]]);
  });
});

describe("What counts as the user changing an axis", () => {
  test("Only a timepoint or z plane that really changed", () => {
    const store = createStore();
    const heard: [string, number][] = [];
    store.set(axisListenerAtom, { onChange: (axis, value) => heard.push([axis, value]) });

    store.set(userAxisChangeAtom, { axis: "T", from: 1, to: 1 });
    store.set(userAxisChangeAtom, { axis: "c", from: 0, to: 1 });
    store.set(userAxisChangeAtom, { axis: "Z", from: 0, to: 2 });

    expect(heard).toEqual([["z", 2]]);
  });
});

describe("View", () => {
  const view = { zoom: 2, target: [10, 10] as [number, number], width: 800, height: 600 };

  function shownWithView(store: Store, name: string): void {
    store.set(showSourcesAtom, [image(name)]);
    store.set(viewStateAtom, view);
  }

  test("Keep holds the view for an image of the same size", () => {
    const store = createStore();
    shownWithView(store, "view-a");

    swap(store, image("view-b"), keepAll);

    expect(store.get(viewStateAtom)).toBe(view);
    expect(store.get(loadInfoAtom)?.kept).toContain("viewState");
  });

  test("Keep reports a reset for another size, which the viewer refits by itself", () => {
    const store = createStore();
    shownWithView(store, "size-a");

    swap(store, image("size-b", { shape: [5, 4, 1024, 1024] }), keepAll);

    expect(store.get(loadInfoAtom)?.reset).toEqual(["viewState"]);
  });

  test("Reset drops the view, so the viewer fits the image again", () => {
    const store = createStore();
    shownWithView(store, "refit-a");

    swap(store, image("refit-b"), {});

    expect(store.get(viewStateAtom)).toBeNull();
  });
});

describe("A request for the image on screen", () => {
  test("is applied at once, clears an error, and drops the trail", () => {
    const store = createStore();
    const shown = { ...image("same"), history: [{ source: urlOf("plate"), name: "Plate" }] };
    store.set(showSourcesAtom, [shown]);
    store.set(failLoadAtom, { url: urlOf("broken"), error: "Not found" });

    store.set(prepareImageAtom, { url: urlOf("same"), request: { ...keepAll, t: 3 } });

    expect(channelsOf(store, shown)[0].t).toBe(3);
    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(shownFirst(store).history).toBeUndefined();
    expect(store.get(loadInfoAtom)).toEqual({
      source: urlOf("same"),
      status: "loaded",
      kept: ["viewState", "channels", "t", "z"],
      reset: [],
    });
  });
});

describe("Grids", () => {
  test("Settings carry from a grid to a field of view", () => {
    const store = createStore();
    const field = image("grid-field", { channels: ["DAPI"] });
    const plate: Image = { ...image("grid-plate", { channels: ["DAPI"] }), loaders: [], rows: 2, columns: 3 };
    plate.loaders = [{ row: 0, col: 0, name: "A1", sources: [field.loader[0]], open: async () => field.loader[0] }];
    store.set(showSourcesAtom, [plate]);
    edit(store, plate, () => ({ contrastLimits: [[7, 70]] }));

    swap(store, field, keepAll);

    expect(channelsOf(store, field)[0].limits).toEqual([7, 70]);
    expect(store.get(loadInfoAtom)?.reset).toEqual(["viewState"]);
  });
});

describe("Images swapped away from", () => {
  test("A reset opens an image seen before as if for the first time", () => {
    const store = createStore();
    const first = image("fresh-a");
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({
      contrastLimits: [
        [20, 120],
        [5, 50],
      ],
    }));
    swap(store, image("fresh-b"), {});

    const again = image("fresh-a");
    swap(store, again, {});

    expect(propsOf(store, again).contrastLimits).toEqual([
      [0, 255],
      [0, 255],
    ]);
  });

  test("A host's request lets go of the images shown before it", () => {
    const store = createStore();
    const first = image("gone-1");
    const second = image("gone-2");
    store.set(showSourcesAtom, [first]);
    store.set(showSourcesAtom, [second]);
    const firstState = layerFamilyAtom(first);
    const secondState = layerFamilyAtom(second);

    swap(store, image("gone-3"), keepAll);

    expect(layerFamilyAtom(first)).not.toBe(firstState);
    expect(layerFamilyAtom(second)).not.toBe(secondState);
  });

  test("One drilled into is let go too", async () => {
    const server = await startFixtureServer();
    const store = createStore();
    const first = image("drill-gone");
    store.set(showSourcesAtom, [first]);
    await store.set(navigateIntoAtom, { id: first.id, source: `${server.url}/image-v04.zarr` });
    await server.close();
    const drilled = shownFirst(store);
    const drilledState = layerFamilyAtom(drilled);

    swap(store, image("drill-next"), keepAll);

    expect(drilled.id).not.toBe(first.id);
    expect(layerFamilyAtom(drilled)).not.toBe(drilledState);
  });

  test("Every image of the one asked for stays, however many it holds", () => {
    const store = createStore();
    const scene = [1, 2, 3, 4, 5].map((n) => image(`scene-${n}`));
    const states = scene.map((part) => layerFamilyAtom(part));

    store.set(prepareImageAtom, { url: urlOf("scene-1"), request: {} });
    store.set(showSourcesAtom, scene);

    scene.forEach((part, i) => expect(layerFamilyAtom(part)).toBe(states[i]));
  });

  test("A return to an image shows the one just loaded", () => {
    const store = createStore();
    store.set(showSourcesAtom, [image("back-to")]);
    swap(store, image("back-from"), keepAll);

    const again = image("back-to");
    swap(store, again, keepAll);

    expect(shownFirst(store).loader).toBe(again.loader);
  });

  test("Without a host's request nothing is dropped, and settings stay with their image", () => {
    const store = createStore();
    const first = image("alone-1");
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({
      contrastLimits: [
        [20, 120],
        [5, 50],
      ],
    }));
    const state = layerFamilyAtom(first);
    for (const name of ["alone-2", "alone-3", "alone-4", "alone-5", "alone-6"]) {
      store.set(showSourcesAtom, [image(name)]);
    }
    const again = image("alone-1");
    store.set(showSourcesAtom, [again]);

    expect(layerFamilyAtom(again)).toBe(state);
    expect(propsOf(store, again).contrastLimits[0]).toEqual([20, 120]);
    expect(shownFirst(store)).toBe(again);
  });
});

describe("What happened to the last load", () => {
  test("A load is reported as it starts, clearing the error before it", () => {
    const store = createStore();
    store.set(failLoadAtom, { url: urlOf("bad"), error: "Not found" });

    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("bad"), status: "error", error: "Not found" });
    expect(store.get(sourceErrorAtom)).toBe("Not found");

    store.set(startLoadAtom, urlOf("good"));

    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("good"), status: "loading" });
    expect(store.get(sourceErrorAtom)).toBeNull();
  });

  test("Going back to the image on screen clears the error", () => {
    const store = createStore();
    store.set(showSourcesAtom, [image("back")]);
    store.set(failLoadAtom, { url: urlOf("bad"), error: "Not found" });

    store.set(keepShownAtom, urlOf("back"));

    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("back"), status: "loaded" });
  });

  test("Preparing an image says it is loading, so an earlier result is not read as its own", () => {
    const store = createStore();
    store.set(showSourcesAtom, [image("before")]);

    store.set(prepareImageAtom, { url: urlOf("after"), request: {} });

    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("after"), status: "loading" });
  });

  test("Preparing an image that failed asks for it to be loaded again", () => {
    const store = createStore();
    store.set(failLoadAtom, { url: urlOf("flaky"), error: "Server error" });

    store.set(prepareImageAtom, { url: urlOf("flaky"), request: {} });

    expect(store.get(loadRetryAtom)).toBe(1);
    expect(store.get(loadInfoAtom)?.status).toBe("loading");
  });

  test("A request is forgotten when another load starts in its place", () => {
    const store = createStore();
    store.set(showSourcesAtom, [image("dropped-a")]);
    store.set(prepareImageAtom, { url: urlOf("dropped-b"), request: { t: 3 } });

    store.set(startLoadAtom, urlOf("dropped-c"));
    const late = image("dropped-b", { defaults: [1, 0] });
    store.set(showSourcesAtom, [late]);

    expect(channelsOf(store, late)[0].t).toBe(1);
  });
});

describe("A drill-down still loading when a host asks for another image", () => {
  /** Start a drill-down into `path`, ask for another image before it lands, and let it finish. */
  async function drillThenSwap(path: string) {
    const server = await startFixtureServer();
    const store = createStore();
    const first = image("drilled-from");
    store.set(showSourcesAtom, [first]);
    const drill = store.set(navigateIntoAtom, { id: first.id, source: `${server.url}/${path}` });
    store.set(prepareImageAtom, { url: urlOf("asked-for"), request: keepAll });
    await drill;
    await server.close();
    return { store, first };
  }

  test("is dropped, so the host's request wins", async () => {
    const { store, first } = await drillThenSwap("image-v04.zarr");

    expect(store.get(sourceInfoAtom)?.map((source) => source.id)).toEqual([first.id]);
    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("asked-for"), status: "loading" });
  });

  test("cannot put its error over the host's request either", async () => {
    const { store } = await drillThenSwap("missing.zarr");

    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("asked-for"), status: "loading" });
  });
});

describe("A drill-down started while a host's image loads", () => {
  /** Ask for an image, and drill into one that is missing before it arrives. */
  async function drillWhileLoading() {
    const server = await startFixtureServer();
    const store = createStore();
    const first = image("clicked-from");
    store.set(showSourcesAtom, [first]);
    store.set(prepareImageAtom, { url: urlOf("host-asked"), request: keepAll });
    store.set(startLoadAtom, urlOf("host-asked"));
    const missing = `${server.url}/missing.zarr`;
    const drill = store.set(navigateIntoAtom, { id: first.id, source: missing });
    const started = () => vi.waitFor(() => expect(store.get(loadInfoAtom)?.source).toBe(missing));
    const drilled = async () => {
      await drill;
      await server.close();
    };
    return { store, started, drilled, arrive: () => store.set(showSourcesAtom, [image("host-asked")]) };
  }

  test("cannot leave its error over the image, having failed first", async () => {
    const { store, drilled, arrive } = await drillWhileLoading();

    await drilled();
    expect(store.get(sourceErrorAtom)).not.toBeNull();
    arrive();

    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(store.get(loadInfoAtom)).toMatchObject({ source: urlOf("host-asked"), status: "loaded" });
  });

  test("nor having failed after it arrived", async () => {
    const { store, started, drilled, arrive } = await drillWhileLoading();

    await started();
    arrive();
    await drilled();

    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(store.get(loadInfoAtom)).toMatchObject({ source: urlOf("host-asked"), status: "loaded" });
  });
});

test("A drill-down that has not started loading when the image arrives never does", async () => {
  const store = createStore();
  const first = image("too-late");
  store.set(showSourcesAtom, [first]);
  const drill = store.set(navigateIntoAtom, { id: first.id, source: urlOf("never-read") });

  store.set(showSourcesAtom, [image("arrived")]);
  await drill;

  expect(store.get(loadInfoAtom)).toMatchObject({ source: urlOf("arrived"), status: "loaded" });
});

test("A change of acquisition cannot put its error over an image shown since", async () => {
  const server = await startFixtureServer();
  const store = createStore();
  const plate = { ...image("plate"), config: { source: `${server.url}/missing.zarr` } };
  store.set(showSourcesAtom, [plate]);
  const change = store.set(setAcquisitionAtom, { id: plate.id, acquisitionId: 1 });

  store.set(showSourcesAtom, [image("shown-since")]);
  await change;
  await server.close();

  expect(store.get(sourceErrorAtom)).toBeNull();
});

describe("A load that another request has overtaken", () => {
  /** An image with edited contrast on screen, and the load of another one running. */
  function loading(name: string) {
    const store = createStore();
    const first = image(`${name}-a`);
    store.set(showSourcesAtom, [first]);
    edit(store, first, () => ({
      contrastLimits: [
        [20, 120],
        [5, 50],
      ],
    }));
    const request = (other: string) => store.set(prepareImageAtom, { url: urlOf(other), request: keepAll });
    request(`${name}-b`);
    store.set(startLoadAtom, urlOf(`${name}-b`));
    const arrive = () => store.set(showSourcesAtom, [image(`${name}-b`)]);
    return { store, first, request, arrive };
  }

  test("is not put on screen, so the next image keeps nothing from it", () => {
    const { store, first, request, arrive } = loading("late");

    request("late-c");
    arrive();
    expect(shownFirst(store).id).toBe(first.id);
    const third = image("late-c");
    store.set(startLoadAtom, urlOf("late-c"));
    store.set(showSourcesAtom, [third]);

    expect(channelsOf(store, third)[0].limits).toEqual([20, 120]);
  });

  test("nor when what was asked for is the image on screen", () => {
    const { store, first, request, arrive } = loading("back");

    request("back-a");
    arrive();

    expect(shownFirst(store).id).toBe(first.id);
    expect(store.get(loadInfoAtom)?.source).toBe(urlOf("back-a"));
  });

  test("nor can its failure cover the screen", () => {
    const { store, request } = loading("failed");

    request("failed-c");
    store.set(failLoadAtom, { url: urlOf("failed-b"), error: "Not found" });

    expect(store.get(sourceErrorAtom)).toBeNull();
    expect(store.get(loadInfoAtom)).toEqual({ source: urlOf("failed-c"), status: "loading" });
  });

  test("but an image asked for again while it loads still arrives", () => {
    const { store, request, arrive } = loading("again");

    request("again-b");
    arrive();

    expect(shownFirst(store).id).toBe("again-b");
  });
});

describe("A plane picked from a list, such as a saved line or region", () => {
  test("counts as the user's own change", () => {
    const store = createStore();
    const shown = image("picked");
    store.set(showSourcesAtom, [shown]);
    const heard: [string, number][] = [];
    store.set(axisListenerAtom, { onChange: (axis, value) => heard.push([axis, value]) });

    store.set(selectPlaneAtom, { axis: "t", value: 3 });
    store.set(selectPlaneAtom, { axis: "t", value: 3 });

    expect(channelsOf(store, shown)[0].t).toBe(3);
    expect(heard).toEqual([["t", 3]]);
  });
});
