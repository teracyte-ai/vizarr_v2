import { REPOSITORY_URL, version } from "@biongff/vizarr";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

/** Shows the viewer. */
export function renderViewer(container: HTMLElement): void {
  // Deliberately a direct console.log rather than the logger: the banner has to appear in
  // production builds, and the logger's debug/info levels are compiled out of them.
  console.log(`[vizarr] v${version} ${REPOSITORY_URL}`);

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
