/**
 * @module
 * The page that makes a time-lapse's video, in a tab of its own. main.tsx imports only from here.
 * Nothing in this folder may import the viewer, whose size the tab has no use for.
 */
import { Box, CssBaseline, ThemeProvider, Typography, createTheme } from "@mui/material";
import { type ReactElement, type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { receiveJob } from "../handoff";
import TimelapseTab from "./components/TimelapseTab";

const theme = createTheme({
  palette: { mode: "dark", background: { default: "#000" } },
  typography: { fontFamily: 'Inter, "Segoe UI", Roboto, Arial, sans-serif', button: { textTransform: "none" } },
});

function Page({ children }: { children: ReactNode }): ReactElement {
  return (
    <StrictMode>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box component="main" sx={{ display: "grid", gap: 2, maxWidth: 960, margin: "0 auto", padding: 3 }}>
          <Typography component="h1" variant="h6">
            Time-lapse
          </Typography>
          {children}
        </Box>
      </ThemeProvider>
    </StrictMode>
  );
}

/** Shows the page, and starts on the job once the window that opened the tab has sent it. */
export async function renderTimelapseTab(container: HTMLElement): Promise<void> {
  document.title = "Time-lapse";
  const root = createRoot(container);
  root.render(<Page>{null}</Page>);

  const job = await receiveJob();
  root.render(
    <Page>
      {job ? <TimelapseTab job={job} /> : <Typography>No job arrived. Start the video again from Vizarr.</Typography>}
    </Page>,
  );
}
