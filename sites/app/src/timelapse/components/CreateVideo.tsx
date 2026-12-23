import type { PixelSourceInfo } from "@biongff/vizarr";
import { Box, Button, Typography } from "@mui/material";
import { type ReactElement, useState } from "react";
import type { Box as Area } from "../box";
import { type LaunchOutcome, launchJob } from "../handoff";
import { buildJob, jobProblem } from "../job";

const MESSAGES: Record<LaunchOutcome, string> = {
  received: "The video is being made in another tab.",
  blocked: "The browser blocked the new tab. Allow pop-ups for this site, then try again.",
  "no-answer": "The new tab did not answer. Close it, then try again.",
};

export interface CreateVideoProps {
  pixelSource: PixelSourceInfo;
  sourceUrl: string | null;
  /** The area drawn, or null. */
  box: Area | null;
  /** The timepoints chosen, in ascending order. */
  timepoints: ReadonlyArray<number>;
  fps: number;
}

/** One press of the button. The area it was for, and how it went, or null while the tab opens. */
interface Launch {
  box: Area;
  outcome: LaunchOutcome | null;
}

/** The button that opens the tab that makes the video, and what came of it or what is missing. */
export default function CreateVideo({ pixelSource, sourceUrl, box, timepoints, fps }: CreateVideoProps): ReactElement {
  const [launch, setLaunch] = useState<Launch | null>(null);
  const problem = jobProblem(pixelSource, box, timepoints);

  const onClick = async (): Promise<void> => {
    if (!box) {
      return;
    }
    const current: Launch = { box, outcome: null };
    setLaunch(current);
    // The tab opens inside this call, before anything is awaited, or it would count as a pop-up.
    const outcome = await launchJob(buildJob(pixelSource, sourceUrl, { box, timepoints, fps }));
    setLaunch((latest) => (latest === current ? { box, outcome } : latest));
  };

  // What came of a video is of no more use once another area is drawn.
  const outcome = launch?.box === box ? launch?.outcome : null;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 0.5, py: 1 }}>
      <Typography component="output" variant="caption" sx={{ flex: 1, color: "text.secondary" }}>
        {problem ?? (outcome ? MESSAGES[outcome] : "")}
      </Typography>
      <Button variant="outlined" disabled={problem !== null} onClick={onClick} sx={{ flexShrink: 0 }}>
        Create video
      </Button>
    </Box>
  );
}
