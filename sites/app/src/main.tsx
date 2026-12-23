import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element not found");
}

// Each page is loaded on its own, so that the tab that makes a time-lapse does not load the viewer.
// `launchJob` in timelapse/handoff.ts opens that tab, so the two have to agree on its address.
const page =
  new URLSearchParams(window.location.search).get("view") === "timelapse"
    ? import("./timelapse/tab").then(({ renderTimelapseTab }) => renderTimelapseTab(rootElement))
    : import("./viewer-page").then(({ renderViewer }) => renderViewer(rootElement));

page.catch((error: unknown) => {
  console.error("[vizarr] The page could not be loaded", error);
  rootElement.style.color = "white";
  rootElement.textContent = "The page could not be loaded. Reload it to try again.";
});
