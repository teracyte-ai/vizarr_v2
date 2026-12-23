import { tokens } from "@biongff/vizarr";
import { Box, Chip } from "@mui/material";
import { type ReactElement, memo } from "react";

export interface TimepointChipsProps {
  timepoints: ReadonlyArray<number>;
  chosen: ReadonlyArray<number>;
  onToggle: (t: number) => void;
}

/** One chip per timepoint, filled when it is chosen. Clicking one adds or removes it. */
function TimepointChips({ timepoints, chosen, onToggle }: TimepointChipsProps): ReactElement {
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
      {timepoints.map((t) => (
        <Chip
          key={t}
          size="small"
          label={t}
          color={picked.has(t) ? "primary" : "default"}
          variant={picked.has(t) ? "filled" : "outlined"}
          onClick={() => onToggle(t)}
          aria-pressed={picked.has(t)}
          aria-label={`Timepoint ${t}`}
          sx={{ minWidth: 36 }}
        />
      ))}
    </Box>
  );
}

/** Memoized, as the card renders again on every move of a drag, and an image can have hundreds of timepoints. */
export default memo(TimepointChips);
