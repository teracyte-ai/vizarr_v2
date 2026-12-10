import path from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), dts({ rollupTypes: true, tsconfigPath: "./tsconfig.json" })],
  build: {
    lib: {
      entry: path.resolve(__dirname, "src/index.tsx"),
      name: "BiongffRoiSelector",
      formats: ["es", "cjs"],
      fileName: (format) => `biongff-roi-selector.${format}.js`,
    },
    rollupOptions: {
      external: [
        "react",
        "react-dom",
        "@mui/material",
        "@mui/icons-material",
        "@emotion/react",
        "@emotion/styled",
        "jotai",
        "@biongff/vizarr",
        // Left for the app to supply, so the ROI layers come from the same copy of deck.gl
        // the viewer draws with. A layer from a second copy draws nothing.
        "deck.gl",
      ],
      output: {
        globals: {
          react: "React",
          "react-dom": "ReactDOM",
        },
      },
    },
  },
});
