import { type ViewerInfo, tokens } from "@biongff/vizarr";
import { ExpandLess, ExpandMore, Straighten } from "@mui/icons-material";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  IconButton,
  Tooltip,
  Typography,
} from "@mui/material";
import { useState } from "react";

import MeasureRow from "./MeasureRow";
import type { Color, DrawnLine } from "./line";
import { viewOfLine } from "./navigate";
import { type PixelSize, formatPixelSize } from "./pixels";
import type { LineTool } from "./useLineTool";

export interface MeasurePanelProps {
  tool: LineTool;
  /** The viewer's state, to go to a line: its view, Z and T, and the panel's width. */
  viewerInfo: ViewerInfo;
}

/** Where the pixel size in the card's header comes from. */
function pixelSizeNote(size: PixelSize | null): string {
  if (!size) {
    return "The pixel size is not known, so lengths are in pixels";
  }

  return size.magnification
    ? `Worked out from the ${size.magnification}x magnification`
    : "The pixel size the file gives";
}

/**
 * The card listing the lines in the field of view, with go to, rename, delete and clear
 * all. Minimized it keeps only its header, a pill that takes almost no room.
 */
export default function MeasurePanel({ tool, viewerInfo }: MeasurePanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const { lines, pixelSize, selectedId } = tool;

  const channelColors = new Map<string, Color>(
    viewerInfo.pixelSource?.channels.map((channel) => [channel.name, channel.color]),
  );

  const goTo = (line: DrawnLine): void => {
    const { pixelSource, viewport } = viewerInfo;
    if (!pixelSource || !viewport) {
      return;
    }
    const view = viewOfLine(line.segment, pixelSource.modelMatrix, viewport, viewerInfo.panelInset);
    viewerInfo.setViewState({ ...view, width: viewport.width, height: viewport.height });
    for (const [axis, index] of line.plane) {
      if (axis === "z") {
        viewerInfo.setZSlice(index);
      } else if (axis === "t") {
        viewerInfo.setTSlice(index);
      }
    }
  };

  return (
    <Box
      sx={{
        width: minimized ? "auto" : 340,
        marginLeft: "auto",
        padding: "4px 8px",
        backgroundColor: tokens.panel.background,
        border: `1px solid ${tokens.panel.border}`,
        borderRadius: `${tokens.panel.radius}px`,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 0.5, py: 0.25 }}>
        <Straighten />
        <Typography variant="caption" sx={{ letterSpacing: "0.04em", textTransform: "uppercase" }}>
          Measure
        </Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          {lines.length}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {!minimized && (
          <Tooltip title={pixelSizeNote(pixelSize)}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {pixelSize ? formatPixelSize(pixelSize) : "px only"}
            </Typography>
          </Tooltip>
        )}
        <Tooltip title={minimized ? "Show measurements" : "Minimize"}>
          <IconButton
            onClick={() => setMinimized((current) => !current)}
            aria-label={minimized ? "Show measurements" : "Minimize"}
          >
            {minimized ? <ExpandMore /> : <ExpandLess />}
          </IconButton>
        </Tooltip>
      </Box>

      {!minimized && (
        <>
          <Divider />
          {lines.length === 0 ? (
            <Typography variant="caption" component="div" sx={{ color: "text.secondary", px: 0.5, py: 1 }}>
              Drag on the image to measure a line. Esc cancels the line being drawn.
            </Typography>
          ) : (
            <>
              <Box sx={{ overflowY: "auto", maxHeight: "50vh", py: 0.5 }}>
                {lines.map((line) => (
                  <MeasureRow
                    key={line.id}
                    line={line}
                    selected={line.id === selectedId}
                    pixelSize={pixelSize}
                    channelColors={channelColors}
                    onSelect={() => tool.select(line.id === selectedId ? null : line.id)}
                    onGoTo={() => goTo(line)}
                    onRename={(name) => tool.rename(line.id, name)}
                    onDelete={() => tool.remove(line.id)}
                  />
                ))}
              </Box>
              <Divider />
              <Box sx={{ py: 0.25 }}>
                <Button onClick={() => setConfirmingClear(true)} sx={{ color: "text.secondary" }}>
                  Clear all
                </Button>
              </Box>
            </>
          )}
        </>
      )}

      <Dialog open={confirmingClear} onClose={() => setConfirmingClear(false)}>
        <DialogTitle>Clear all measurements</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete all {lines.length} measurement{lines.length === 1 ? "" : "s"} in this field of view? They are not
            saved anywhere, so this cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmingClear(false)}>Cancel</Button>
          <Button
            color="error"
            onClick={() => {
              setConfirmingClear(false);
              tool.clear();
            }}
          >
            Clear all
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
