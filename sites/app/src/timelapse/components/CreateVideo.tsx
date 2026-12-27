import { DEFAULT_LABEL_COLORS, type PixelSourceInfo } from "@biongff/vizarr";
import { Box, Button, Typography } from "@mui/material";
import { type ReactElement, useState } from "react";
import type { Box as Area } from "../box";
import { type LaunchOutcome, launchJob } from "../handoff";
import { useEncoderSupport } from "../hooks/useEncoderSupport";
import { buildJob, jobProblem } from "../job";
import type { LabelColor } from "../labels";

const MESSAGES: Record<LaunchOutcome, string> = {
  received: "The video is being made in another tab.",
  blocked: "The browser blocked the new tab. Allow pop-ups for this site, then try again.",
  "no-answer": "The new tab did not answer. Close it, then try again.",
};

/** The viewer's colors for the labels without their own. In the job, as the new tab does not load the viewer. */
const PALETTE: ReadonlyArray<LabelColor> = DEFAULT_LABEL_COLORS.map(([r, g, b], labelValue) => ({
  labelValue,
  rgba: [r, g, b, 255],
}));
const NO_ENCODER = "This browser can't make this video. Try another browser.";

export interface CreateVideoProps {
  pixelSource: PixelSourceInfo;
  sourceUrl: string | null;
  /** The area drawn, or null. */
  box: Area | null;
  /** The timepoints chosen, in ascending order. */
  timepoints: ReadonlyArray<number>;
  fps: number;
  missingProblem: string | null;
  onCheckAgain: (() => void) | null;
}

/** One press of the button. The area it was for, and how it went, or null while the tab opens. */
interface Launch {
  box: Area;
  outcome: LaunchOutcome | null;
}

/** The button that opens the tab that makes the video, and what came of it or what is missing. */
export default function CreateVideo({
  pixelSource,
  sourceUrl,
  box,
  timepoints,
  fps,
  missingProblem,
  onCheckAgain,
}: CreateVideoProps): ReactElement {
  const [launch, setLaunch] = useState<Launch | null>(null);
  const problem = missingProblem ?? jobProblem(pixelSource, box, timepoints);
  const job = box && !problem ? buildJob(pixelSource, sourceUrl, { box, timepoints, fps }, PALETTE) : null;
  // Until the browser has answered, the button works. The tab asks again before it starts.
  const refused = useEncoderSupport(job) === false;

  const onClick = async (): Promise<void> => {
    if (!box || !job) {
      return;
    }
    const current: Launch = { box, outcome: null };
    setLaunch(current);
    // The tab opens inside this call, before anything is awaited, or it would count as a pop-up.
    const outcome = await launchJob(job);
    setLaunch((latest) => (latest === current ? { box, outcome } : latest));
  };

  // What came of a video is of no more use once another area is drawn.
  const outcome = launch?.box === box ? launch?.outcome : null;
  const message = problem ?? (refused ? NO_ENCODER : outcome ? MESSAGES[outcome] : "");

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 0.5, py: 1 }}>
      <Typography component="output" variant="caption" sx={{ flex: 1, color: "text.secondary" }}>
        {message}
      </Typography>
      {onCheckAgain && (
        <Button onClick={onCheckAgain} sx={{ flexShrink: 0 }}>
          Try again
        </Button>
      )}
      <Button variant="outlined" disabled={!job || refused} onClick={onClick} sx={{ flexShrink: 0 }}>
        Create video
      </Button>
    </Box>
  );
}
