import { type ViewerInfo, tokens } from "@biongff/vizarr";
import { ExpandLess, ExpandMore, Movie } from "@mui/icons-material";
import { Box, Button, Divider, IconButton, TextField, Tooltip, Typography } from "@mui/material";
import { type ReactElement, useState } from "react";
import { CARD_GAP, TOOLBAR_WIDTH } from "../../shared";
import type { BoxTool } from "../hooks/useBoxTool";
import { useMissingCheck } from "../hooks/useMissingCheck";
import { useTimepointChoice } from "../hooks/useTimepointChoice";
import { judgeMissing } from "../missing";
import { missingNote, missingProblem } from "../missing-check";
import { DEFAULT_FPS, FPS_OPTIONS, timepointCount, videoSeconds } from "../timepoints";
import CreateVideo from "./CreateVideo";
import TimepointChips from "./TimepointChips";

export interface TimelapsePanelProps {
  tool: BoxTool;
  /** The viewer's state: The image, how it is shown, and the panel's width. */
  viewerInfo: ViewerInfo;
}

/** What the video will be. */
function summary(frames: number, fps: number): string {
  return `${frames} ${frames === 1 ? "frame" : "frames"}, ${videoSeconds(frames, fps).toFixed(1)}s long`;
}

/**
 * The time-lapse card: How to draw the area, the timepoints to use, the speed, and the button that
 * makes the video.
 * It sits beside the toolbar. Minimized it keeps only its header.
 */
export default function TimelapsePanel({ tool, viewerInfo }: TimelapsePanelProps): ReactElement {
  const [minimized, setMinimized] = useState(false);
  const [fps, setFps] = useState(DEFAULT_FPS);
  const { pixelSource, sourceUrl, panelInset } = viewerInfo;
  const choice = useTimepointChoice(pixelSource ? timepointCount(pixelSource) : 1, sourceUrl);
  const check = useMissingCheck(pixelSource);
  const verdict = judgeMissing(choice.timepoints, check.missing);
  const note = missingNote(verdict);
  const frames = choice.chosen.filter((t) => !check.missing.has(t));

  return (
    <Box
      sx={{
        position: "absolute",
        zIndex: 1,
        top: CARD_GAP,
        left: panelInset + TOOLBAR_WIDTH,
        width: minimized ? "auto" : 340,
        maxWidth: `calc(100% - ${panelInset + TOOLBAR_WIDTH + CARD_GAP}px)`,
        maxHeight: `calc(100% - ${2 * CARD_GAP}px)`,
        overflowY: "auto",
        padding: "4px 8px",
        backgroundColor: tokens.panel.background,
        border: `1px solid ${tokens.panel.border}`,
        borderRadius: `${tokens.panel.radius}px`,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 0.5, py: 0.25 }}>
        <Movie />
        <Typography variant="caption" sx={{ letterSpacing: "0.04em", textTransform: "uppercase" }}>
          Time-lapse
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Tooltip title={minimized ? "Show time-lapse" : "Minimize"}>
          <IconButton
            onClick={() => setMinimized((current) => !current)}
            aria-label={minimized ? "Show time-lapse" : "Minimize"}
          >
            {minimized ? <ExpandMore /> : <ExpandLess />}
          </IconButton>
        </Tooltip>
      </Box>

      {!minimized && (
        <>
          <Divider />
          <Box sx={{ px: 0.5, py: 1 }}>
            <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
              {tool.box
                ? "Drag again to replace the area."
                : "Drag on the image to choose the area. Esc cancels the area being drawn."}
            </Typography>
          </Box>

          <Divider />
          <Box sx={{ px: 0.5, py: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Typography variant="body2">Timepoints</Typography>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {frames.length} of {choice.timepoints.length}
              </Typography>
              <Box sx={{ flex: 1 }} />
              <Button onClick={choice.chooseAll} sx={{ color: "text.secondary", minWidth: 0 }}>
                All
              </Button>
              <Button onClick={choice.chooseNone} sx={{ color: "text.secondary", minWidth: 0 }}>
                None
              </Button>
            </Box>
            <TimepointChips
              timepoints={choice.timepoints}
              chosen={choice.chosen}
              missing={check.missing}
              onToggle={choice.toggle}
            />
            {note && (
              <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
                {note}
              </Typography>
            )}
          </Box>

          <Divider />
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 0.5, py: 1 }}>
            <TextField
              label="Speed"
              size="small"
              select
              value={fps}
              onChange={(event) => setFps(Number(event.target.value))}
              slotProps={{ select: { native: true } }}
              sx={{ width: 150 }}
            >
              {FPS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} frames/s
                </option>
              ))}
            </TextField>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {summary(frames.length, fps)}
            </Typography>
          </Box>
          <Divider />
          {pixelSource && (
            <CreateVideo
              pixelSource={pixelSource}
              sourceUrl={sourceUrl}
              box={tool.box}
              timepoints={frames}
              fps={fps}
              missingProblem={missingProblem(check.status, verdict, check.failure)}
              onCheckAgain={check.status === "failed" ? check.retry : null}
            />
          )}
        </>
      )}
    </Box>
  );
}
