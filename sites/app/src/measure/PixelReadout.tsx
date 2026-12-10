import { type PixelSourceInfo, tokens } from "@biongff/vizarr";
import { Box, Typography } from "@mui/material";

import { pixelSizeOf } from "./pixels";
import { type ReadoutPlacement, formatPosition, formatValue, readoutPosition } from "./readout";
import type { HoverReadoutState } from "./useHoverReadout";

export interface PixelReadoutProps {
  readout: HoverReadoutState;
  pixelSource: PixelSourceInfo;
  /** The viewer's `panelInset`, so the box in the corner stays clear of the panel. */
  panelInset: number;
  /** The viewer's `viewport`, so a box beside the pointer stays on the canvas. */
  viewport: { width: number; height: number } | null;
  placement?: ReadoutPlacement;
}

/**
 * The pixel under the pointer: where it is, and its value in each channel on screen.
 * It lets the pointer through, so it never gets in the way of hovering or drawing.
 */
export default function PixelReadout({
  readout,
  pixelSource,
  panelInset,
  viewport,
  placement = "corner",
}: PixelReadoutProps) {
  const pixelSize = pixelSizeOf(pixelSource.levels[0]);
  return (
    <Box
      sx={{
        position: "absolute",
        ...readoutPosition(placement, panelInset, readout.screen, viewport),
        zIndex: 1,
        pointerEvents: "none",
        minWidth: 160,
        padding: "6px 10px",
        backgroundColor: tokens.panel.background,
        border: `1px solid ${tokens.panel.border}`,
        borderRadius: `${tokens.panel.radius}px`,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
        {formatPosition(readout.pixel, pixelSize)}
      </Typography>
      {pixelSource.channels.map((channel, index) => (
        <Box
          key={channel.selection.join(",")}
          sx={{ display: "flex", alignItems: "center", gap: 0.75, opacity: channel.visible ? 1 : 0.5 }}
        >
          <Box
            sx={{
              width: 8,
              height: 8,
              borderRadius: "2px",
              flexShrink: 0,
              backgroundColor: `rgb(${channel.color.join(",")})`,
            }}
          />
          <Typography variant="caption" sx={{ flex: 1 }}>
            {channel.name}
          </Typography>
          <Typography variant="caption">{readout.values ? formatValue(readout.values[index]) : "..."}</Typography>
        </Box>
      ))}
    </Box>
  );
}
