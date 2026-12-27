import { tokens } from "@biongff/vizarr";
import { Box, Chip, Tooltip } from "@mui/material";
import { type ReactElement, memo } from "react";

export interface TimepointChipsProps {
  timepoints: ReadonlyArray<number>;
  chosen: ReadonlyArray<number>;
  missing: ReadonlySet<number>;
  onToggle: (t: number) => void;
}

/** One chip per timepoint, filled when it is chosen. Clicking one adds or removes it. */
function TimepointChips({ timepoints, chosen, missing, onToggle }: TimepointChipsProps): ReactElement {
  const picked = new Set(chosen);

  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        gap: 0.5,
        maxHeight: "30vh",
        overflowY: "auto",
        py: 0.5,
        "&::-webkit-scrollbar": { width: "8px" },
        "&::-webkit-scrollbar-thumb": { background: tokens.scrollbarThumb, borderRadius: "8px" },
        scrollbarColor: `${tokens.scrollbarThumb} transparent`,
      }}
    >
      {timepoints.map((t) => {
        const noImage = missing.has(t);
        const used = picked.has(t) && !noImage;
        const chip = (
          <Chip
            key={t}
            size="small"
            label={t}
            color={used ? "primary" : "default"}
            variant={used ? "filled" : "outlined"}
            disabled={noImage}
            onClick={() => onToggle(t)}
            aria-pressed={used}
            aria-label={noImage ? `Timepoint ${t}, no image` : `Timepoint ${t}`}
            sx={{ minWidth: 36 }}
          />
        );

        // A disabled chip does not notice the pointer, so the tooltip listens on a box around it.
        return noImage ? (
          <Tooltip key={t} title="No image">
            <Box component="span" sx={{ display: "inline-flex" }}>
              {chip}
            </Box>
          </Tooltip>
        ) : (
          chip
        );
      })}
    </Box>
  );
}

/** Memoized, as the card renders again on every move of a drag, and an image can have hundreds of timepoints. */
export default memo(TimepointChips);
