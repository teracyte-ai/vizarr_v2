import { Delete, Edit, MyLocation } from "@mui/icons-material";
import { Box, IconButton, TextField, Tooltip, Typography } from "@mui/material";
import { useState } from "react";

import Swatch from "./Swatch";
import {
  type Color,
  type DrawnLine,
  formatLength,
  formatPhysical,
  lineColor,
  lineLength,
  lineMeans,
  lineTitle,
  planeName,
} from "./line";
import type { PixelSize } from "./pixels";

export interface MeasureRowProps {
  line: DrawnLine;
  /** Open, showing the line's details and actions. */
  selected: boolean;
  pixelSize: PixelSize;
  channelColors: ReadonlyMap<string, Color>;
  onSelect: () => void;
  onGoTo: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}

const ACTION_SX = { color: "grey.400", p: 0.25 };
const ACTION_ICON_SX = { fontSize: 14 };

/**
 * One line in the card: its color, number and name, and length. Open, it adds the length
 * in pixels, its plane, each channel's mean, and go to, rename and delete.
 */
export default function MeasureRow({
  line,
  selected,
  pixelSize,
  channelColors,
  onSelect,
  onGoTo,
  onRename,
  onDelete,
}: MeasureRowProps) {
  const [renaming, setRenaming] = useState(false);
  const length = lineLength(line.segment, pixelSize);
  const plane = planeName(line.plane);

  return (
    <Box sx={{ borderRadius: 0.5, backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : undefined }}>
      <Box
        onClick={onSelect}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.75,
          px: 0.5,
          py: 0.5,
          cursor: "pointer",
          borderRadius: 0.5,
          "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.05)" },
        }}
      >
        <Swatch color={lineColor(line.number)} />
        {renaming ? (
          <TextField
            autoFocus
            variant="standard"
            size="small"
            defaultValue={line.name}
            placeholder={`#${line.number} name`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              const input = event.target as HTMLInputElement;
              if (event.key === "Escape") {
                input.value = line.name;
                input.blur();
              } else if (event.key === "Enter") {
                input.blur();
              }
            }}
            onBlur={(event) => {
              onRename(event.target.value);
              setRenaming(false);
            }}
            slotProps={{ htmlInput: { "aria-label": "Measurement name", style: { fontSize: 12 } } }}
            sx={{ flex: 1 }}
          />
        ) : (
          <Typography
            variant="caption"
            sx={{ flex: 1, minWidth: 0, overflow: "hidden", textOverFlow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {lineTitle(line)}
          </Typography>
        )}
        <Typography variant="caption" sx={{ fontVariantNumeric: "tabular-nums" }}>
          {formatPhysical(length.physical, pixelSize.unit)}
        </Typography>
      </Box>
      {selected && (
        <Box sx={{ pl: 2.25, pr: 0.5, pb: 0.5 }}>
          <Typography variant="caption" component="div" sx={{ color: "text.secondary" }}>
            {plane ? `${formatLength(length, pixelSize.unit)} - ${plane}` : formatLength(length, pixelSize.unit)}
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: 1.5, mt: 0.25 }}>
            {lineMeans(line).map(([name, value]) => (
              <Box key={name} sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>
                <Swatch color={channelColors.get(name)} />
                <Tooltip title={name}>
                  <Typography
                    variant="caption"
                    sx={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  >
                    {name}
                  </Typography>
                </Tooltip>
                <Typography variant="caption" sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  {value}
                </Typography>
              </Box>
            ))}
          </Box>
          <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 0.25 }}>
            <Tooltip title="Go to">
              <IconButton onClick={onGoTo} aria-label="Go to" sx={ACTION_SX}>
                <MyLocation sx={ACTION_ICON_SX} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Rename">
              <IconButton onClick={() => setRenaming(true)} aria-label="Rename" sx={ACTION_SX}>
                <Edit sx={ACTION_ICON_SX} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Delete">
              <IconButton onClick={onDelete} aria-label="Delete" sx={ACTION_SX}>
                <Delete sx={ACTION_ICON_SX} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      )}
    </Box>
  );
}
