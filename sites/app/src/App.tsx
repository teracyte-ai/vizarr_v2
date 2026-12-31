import { type ViewState, type ViewerInfo, Vizarr, createLogger, theme } from "@biongff/vizarr";

import { AnndataController, AnndataProvider, type labelColor } from "@biongff/anndata-zarr";
import type { PendingRoi, RoiDrawState, SavedRoi } from "@biongff/roi-selector";
import { RoiSelector, useRoiDeckExtension } from "@biongff/roi-selector";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import debounce from "just-debounce-it";
import * as React from "react";

import "@biongff/anndata-zarr/dist/anndata-zarr.css";
import { useHostBridge } from "./bridge/useHostBridge";
import { MeasurePanel, PixelReadout, useHoverReadout, useLineTool, usePixelSize } from "./measure";
import { createMoveDetector, isLateReport } from "./navigation";
import { TimelapsePanel, useBoxTool } from "./timelapse";

const log = createLogger("vizarr:app");

const EMPTY_COLORS: labelColor[] = [];

function parseViewStateFromUrl(): ViewState | undefined {
  const url = new URL(window.location.href);
  const viewStateString = url.searchParams.get("viewState");

  if (viewStateString) {
    try {
      return JSON.parse(viewStateString);
    } catch (e) {
      log.warn("Ignoring an unparseable viewState in the URL", e);
    }
  }

  return undefined;
}

interface Tables {
  urls: string[];
  /** Keyed by position rather than a fixed-length array, so the number of sources can change. */
  colors: Record<number, labelColor[]>;
}

const isSameList = (a: readonly string[], b: readonly string[]): boolean => a.join("\u0000") === b.join("\u0000");

export default function App() {
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("roi")) {
      url.searchParams.set("roi", "0");
      window.history.replaceState(window.history.state, "", url.href);
    }
  }, []);

  // Read once on mount. These are inputs; the URL writes below are outputs, kept so a
  // view can be shared by link.
  const {
    sources: initialSources,
    trail: initialTrail,
    labels: initialLabels,
    viewState,
    enableRoi,
    enableMeasure,
    enableTimelapse,
    tableURLs: initialTableURLs,
  } = React.useMemo(() => {
    const { searchParams } = new URL(window.location.href);
    return {
      sources: searchParams.getAll("source"),
      // Ancestors of the source, oldest first, so the breadcrumb survives a reload, the
      // browser's Back and a shared link.
      trail: searchParams.getAll("from"),
      labels: searchParams.getAll("label"),
      viewState: parseViewStateFromUrl(),
      enableRoi: searchParams.get("roi") === "1",
      enableMeasure: searchParams.get("measure") !== "0",
      enableTimelapse: searchParams.get("timelapse") !== "0",
      tableURLs: searchParams.getAll("anndata"),
    };
  }, []);

  // Held in state rather than read from the URL on each render, so that drilling into a
  // plate and the browser's own history both have one place to change it. Re-reading the
  // URL every render would hand the viewer a new array each time and reload everything.
  const [sources, setSources] = React.useState(initialSources);
  const [trail, setTrail] = React.useState(initialTrail);

  // The label images and tables that came with the sources, by position. The colors a table gives
  // are held with it, so that they go when it does.
  const [labels, setLabels] = React.useState(initialLabels);
  const [tables, setTables] = React.useState<Tables>({ urls: initialTableURLs, colors: {} });

  // The image a host last asked for, while that request is the last thing that moved the app.
  const askedByHost = React.useRef<string | null>(null);

  // Record a drill-down in the URL so the view can be shared and stepped back through.
  // pushState rather than replaceState: a well is somewhere you navigated to, and Back
  // should return to the plate. A host's swap replaces the entry instead, as in a frame a new
  // one would add to the Back history of the page around it.
  const handleSourceChange = React.useCallback(
    (url: string, nextTrail: string[], entry: "push" | "replace" = "push") => {
      // Compared out here rather than inside a state updater: an updater can be invoked
      // more than once for one change, and this one writes history.
      const sameSource = sources.length === 1 && sources[0] === url;
      const sameTrail = trail.join("\u0000") === nextTrail.join("\u0000");
      // A replace is written even when nothing seems to change: this closure may not have seen
      // the swap just before it.
      if (entry === "push" && sameSource && sameTrail) {
        return;
      }
      askedByHost.current = entry === "replace" ? url : null;
      const next = new URL(window.location.href);
      if (entry === "replace" && !isSameList(next.searchParams.getAll("source"), [url])) {
        // They describe the image being left, and would be drawn over the next one.
        next.searchParams.delete("label");
        next.searchParams.delete("anndata");
        setLabels([]);
        setTables({ urls: [], colors: {} });
      }
      next.searchParams.delete("source");
      next.searchParams.append("source", url);
      // The trail travels with the source: together they say where you are and how you
      // got there, which is what Back and a shared link both need.
      next.searchParams.delete("from");
      for (const step of nextTrail) {
        next.searchParams.append("from", step);
      }
      // The view belongs to the image being left; the next one fits itself. A host's swap may
      // keep the view, and writes the new one here when it does not.
      if (entry === "push") {
        next.searchParams.delete("viewState");
      }
      window.history[entry === "push" ? "pushState" : "replaceState"](window.history.state, "", next.href);
      setSources([url]);
      setTrail(nextTrail);
    },
    [sources, trail],
  );

  // Follow the browser's own history, restoring the trail along with the source so the
  // breadcrumb is whole again after a Back.
  React.useEffect(() => {
    const onPopState = () => {
      const { searchParams } = new URL(window.location.href);
      const nextSources = searchParams.getAll("source");
      const nextTrail = searchParams.getAll("from");
      const nextLabels = searchParams.getAll("label");
      const nextTables = searchParams.getAll("anndata");
      askedByHost.current = null;
      setSources((current) => (current.join("\u0000") === nextSources.join("\u0000") ? current : nextSources));
      setTrail((current) => (current.join("\u0000") === nextTrail.join("\u0000") ? current : nextTrail));
      // Changed only by going back or forward past a host's swap.
      setLabels((current) => (isSameList(current, nextLabels) ? current : nextLabels));
      setTables((current) => (isSameList(current.urls, nextTables) ? current : { urls: nextTables, colors: {} }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const labelColours = React.useMemo(
    () => sources.map((_source, i) => tables.colors[i] ?? EMPTY_COLORS),
    [sources, tables.colors],
  );

  // Debounced viewState change handler
  const handleViewStateChange = React.useMemo(
    () =>
      debounce((update: ViewState) => {
        const url = new URL(window.location.href);
        url.searchParams.set(
          "viewState",
          JSON.stringify({
            target: update.target,
            zoom: update.zoom,
          }),
        );
        window.history.replaceState(window.history.state, "", url.href);
      }, 200),
    [],
  );

  const selectCallback = React.useCallback((colorData: labelColor[], i: number) => {
    setTables((prev) =>
      prev.colors[i] === colorData ? prev : { ...prev, colors: { ...prev.colors, [i]: colorData } },
    );
  }, []);

  const anndataControllers = React.useMemo(() => {
    return sources.map((_s, i) => {
      if (!tables.urls[i]) return null;
      return (
        <AnndataController
          key={tables.urls[i]}
          adata={tables.urls[i]}
          callback={(colorData: labelColor[]) => selectCallback(colorData, i)}
        />
      );
    });
  }, [tables.urls, sources, selectCallback]);

  const [viewerInfo, setViewerInfo] = React.useState<ViewerInfo | null>(null);
  // The panels move to a plane when the user picks a line or an ROI from their list, which a
  // host follows as it does the slider.
  const panelViewerInfo = React.useMemo(
    () =>
      viewerInfo && {
        ...viewerInfo,
        setTSlice: (t: number) => viewerInfo.selectPlane("t", t),
        setZSlice: (z: number) => viewerInfo.selectPlane("z", z),
      },
    [viewerInfo],
  );

  // The viewer navigates itself when a plate is drilled into; this is how the app hears
  // about it. Only meaningful for a single source, which is what a drill-down produces.
  // The effect also runs when the app's own source changes, as `Back` does, while the viewer
  // still reports the image being left. Only a new report is followed, or `Back` would be
  // undone. Reports are recorded with several sources too, so the last one is always known.
  const [hasMoved] = React.useState(createMoveDetector);
  const navigatedTo = viewerInfo?.sourceUrl;
  const navigatedTrail = viewerInfo?.trail;
  React.useEffect(() => {
    if (!navigatedTo || !hasMoved(navigatedTo, navigatedTrail ?? [])) {
      return;
    }
    if (isLateReport(askedByHost.current, navigatedTo, navigatedTrail ?? [])) {
      return;
    }
    if (sources.length <= 1) {
      handleSourceChange(navigatedTo, navigatedTrail ?? []);
    }
  }, [navigatedTo, navigatedTrail, sources.length, handleSourceChange, hasMoved]);

  // ---- ROI state (lifted to app level) ----
  const [roiDrawState, setRoiDrawState] = React.useState<RoiDrawState>(null);
  const [savedRois, setSavedRois] = React.useState<SavedRoi[]>([]);
  const [pendingRoi, setPendingRoi] = React.useState<PendingRoi | null>(null);

  // ---- Host bridge ----
  // Lets an embedding page swap the image in place and follow the timepoint.
  const showForHost = React.useCallback(
    (url: string) => {
      // ROIs belong to the image they were drawn on, which a host swaps without the user asking.
      if (sources.length !== 1 || sources[0] !== url) {
        setRoiDrawState(null);
        setSavedRois([]);
        setPendingRoi(null);
      }
      handleSourceChange(url, [], "replace");
    },
    [sources, handleSourceChange],
  );
  const onUserAxisChange = useHostBridge({ viewerInfo, sources, show: showForHost });

  // ---- ROI deck.gl integration (layers, click, hover) ----
  // The viewer's toolbar owns the ROI tool; the panel and pointer handling follow it.
  const selecting = enableRoi && viewerInfo?.interactionMode === "select";

  const { layers, cursor, onClick, onHover } = useRoiDeckExtension({
    roiDrawState,
    setRoiDrawState,
    savedRois,
    pendingRoi,
    setPendingRoi,
    imageBounds: viewerInfo?.imageBounds ?? null,
    zInfo: viewerInfo?.zInfo ?? null,
    tInfo: viewerInfo?.tInfo ?? null,
  });
  // ---- Measure tools ----
  // While the Measure tool is selected, the pointer reads the pixel under it.
  const measuring = enableMeasure && viewerInfo?.interactionMode === "measure";
  const { onHover: onMeasureHover, readout } = useHoverReadout(viewerInfo?.pixelSource ?? null, measuring);
  // Dragging draws a line. Lines stay on screen in every mode, until the field of view is left.
  const pixelSize = usePixelSize(viewerInfo?.pixelSource ?? null, viewerInfo?.sourceUrl ?? null);
  const lineTool = useLineTool(viewerInfo?.pixelSource ?? null, measuring, viewerInfo?.sourceUrl ?? null, pixelSize);
  // ---- Time-lapse tool ----
  // While the Time-lapse tool is selected, dragging draws the video's area.
  const timelapsing = enableTimelapse && viewerInfo?.interactionMode === "timelapse";
  const boxTool = useBoxTool(viewerInfo?.pixelSource ?? null, timelapsing, viewerInfo?.sourceUrl ?? null);
  const additionalLayers = React.useMemo(
    () => [...(enableRoi ? layers : []), ...lineTool.layers, ...boxTool.layers],
    [enableRoi, layers, lineTool.layers, boxTool.layers],
  );
  // The drag props go to whichever tool is on.
  const dragTool = measuring ? lineTool : timelapsing ? boxTool : null;
  return (
    <div style={{ position: "fixed", inset: 0, backgroundColor: "black" }}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <AnndataProvider>
          <div className="container-right">
            {selecting && panelViewerInfo && (
              <RoiSelector
                roiDrawState={roiDrawState}
                setRoiDrawState={setRoiDrawState}
                savedRois={savedRois}
                setSavedRois={setSavedRois}
                pendingRoi={pendingRoi}
                setPendingRoi={setPendingRoi}
                viewerInfo={panelViewerInfo}
              />
            )}
            {anndataControllers}
          </div>
          <Vizarr
            // The ThemeProvider above already covers the viewer and the plugin panels.
            theme={null}
            sources={sources}
            labels={labels}
            trail={trail}
            viewState={viewState}
            onViewerStateChange={setViewerInfo}
            onViewStateChange={handleViewStateChange}
            onUserAxisChange={onUserAxisChange}
            additionalLayers={additionalLayers}
            pluginCursor={selecting ? cursor : measuring || timelapsing ? "crosshair" : undefined}
            // Only intercept pointer events while the select tool is active, so panning
            // stays unaffected; saved ROI layers keep rendering either way.
            onPluginClick={selecting ? onClick : undefined}
            onPluginHover={selecting ? onHover : measuring ? onMeasureHover : undefined}
            onPluginDragStart={dragTool?.onDragStart}
            onPluginDrag={dragTool?.onDrag}
            onPluginDragEnd={dragTool?.onDragEnd}
            labelColours={labelColours}
            enableSelectTool={enableRoi}
            enableMeasureTool={enableMeasure}
            enableTimelapseTool={enableTimelapse}
          />
          {measuring && panelViewerInfo?.pixelSource && <MeasurePanel tool={lineTool} viewerInfo={panelViewerInfo} />}
          {timelapsing && viewerInfo?.pixelSource && <TimelapsePanel tool={boxTool} viewerInfo={viewerInfo} />}
          {readout && viewerInfo?.pixelSource && (
            <PixelReadout
              readout={readout}
              pixelSource={viewerInfo.pixelSource}
              pixelSize={pixelSize}
              panelInset={viewerInfo.panelInset}
              viewport={viewerInfo.viewport}
            />
          )}
        </AnndataProvider>
      </ThemeProvider>
    </div>
  );
}
