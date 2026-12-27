import { Alert, Box, Button, LinearProgress, Typography } from "@mui/material";
import { type ReactElement, useEffect, useState } from "react";
import type { TimelapseJob } from "../../job";
import { useCloseWarning } from "../hooks/useCloseWarning";
import { type JobState, useJobRun } from "../hooks/useJobRun";
import ReadyVideo from "./ReadyVideo";

/** The tab's title, the only sign of how the job is doing while the user is in another tab. */
const TITLES: Record<JobState["phase"], string> = {
  running: "Making video",
  ready: "Video ready",
  canceled: "Video canceled",
  failed: "Video stopped",
};

/** The page's first line. */
function statusText(phase: JobState["phase"], fileName: string, downloaded: boolean): string {
  switch (phase) {
    case "running":
      return `Making ${fileName}`;
    case "ready":
      return downloaded ? `Download started: ${fileName}` : "Your video is ready. It has not been saved yet.";
    case "canceled":
      return "Canceled. No video was made.";
    case "failed":
      return "Stopped. No video was made.";
  }
}

export interface TimelapseTabProps {
  job: TimelapseJob;
}

/** Makes one job's video and shows how far it is, then the video itself. */
export default function TimelapseTab({ job }: TimelapseTabProps): ReactElement {
  const { state, cancel } = useJobRun(job);
  const [downloaded, setDownloaded] = useState(false);
  const { phase } = state;

  useCloseWarning(phase === "running" || (phase === "ready" && !downloaded));
  useEffect(() => {
    document.title = TITLES[phase];
  }, [phase]);

  return (
    <>
      {/* One element for every phase, as screen readers only read out changes to one already there. */}
      <Typography component="output" sx={{ overflowWrap: "anywhere" }}>
        {statusText(phase, job.fileName, downloaded)}
      </Typography>
      {state.phase === "running" && (
        <>
          <LinearProgress
            variant="determinate"
            value={(100 * state.done) / state.total}
            aria-label="Timepoints finished"
          />
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {state.done} of {state.total} timepoints, {job.fps} frames/s
          </Typography>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {state.timeLeft}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              Keep this tab open until you have downloaded the video. Closing it cancels the video.
            </Typography>
            <Button variant="outlined" onClick={cancel}>
              Cancel
            </Button>
          </Box>
        </>
      )}
      {state.phase === "ready" && <ReadyVideo job={job} result={state} onDownload={() => setDownloaded(true)} />}
      {state.phase === "failed" && (
        <Alert severity="error" variant="outlined">
          {state.message}
        </Alert>
      )}
    </>
  );
}
