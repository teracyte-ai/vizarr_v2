// @vitest-environment happy-dom
import { Provider, atom, useAtomValue } from "jotai";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import AddChannelButton from "../src/components/LayerController/AddChannelButton";
import { LayerStateContext, SourceDataContext } from "../src/hooks";
import type { LayerState, SourceData } from "../src/state";

// The package holds thousands of icons, which are slow to load.
vi.mock("@mui/icons-material", () => ({ Add: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Presses ADD and picks GFP, with the given channels on screen, and returns the new channel's selection. */
async function addGfp(onScreen: number[][]): Promise<number[]> {
  const source = {
    id: "image",
    names: ["DAPI", "GFP"],
    colors: ["#ffffff", "#ffffff"],
    contrast_limits: [
      [0, 255],
      [0, 255],
    ],
    channel_axis: 1,
    defaults: { selection: [1, 0, 0, 0, 0] },
  } as unknown as SourceData & { id: string };
  const layerProps = {
    selections: onScreen,
    colors: onScreen.map(() => [255, 255, 255]),
    contrastLimits: onScreen.map(() => [0, 255]),
    contrastLimitsRange: onScreen.map(() => [0, 255]),
    channelsVisible: onScreen.map(() => true),
  };
  const layerAtom = atom({ id: "image", layerProps } as unknown as LayerState & { id: string });
  let selections: number[][] = [];
  const Probe = () => {
    selections = useAtomValue(layerAtom).layerProps.selections;
    return null;
  };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await React.act(async () => {
    root.render(
      <Provider>
        <SourceDataContext.Provider value={atom(source)}>
          <LayerStateContext.Provider value={layerAtom}>
            <AddChannelButton />
            <Probe />
          </LayerStateContext.Provider>
        </SourceDataContext.Provider>
      </Provider>,
    );
  });
  const press = (selector: string, text: string) =>
    React.act(async () => {
      const found = [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.trim() === text);
      found?.click();
    });
  await press("button", "ADD");
  await press("[role=menuitem]", "GFP");
  await React.act(async () => root.unmount());
  expect(selections).toHaveLength(onScreen.length + 1);
  return selections[onScreen.length];
}

test("An added channel is on the timepoint and z plane on screen", async () => {
  expect(await addGfp([[3, 0, 2, 0, 0]])).toEqual([3, 1, 2, 0, 0]);
});

test("With no channel on screen, it is on the image's default plane", async () => {
  expect(await addGfp([])).toEqual([1, 1, 0, 0, 0]);
});
