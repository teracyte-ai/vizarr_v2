import { Box } from "@mui/material";
import type { Color } from "./line";

export interface SwatchProps {
  /** Left empty when there is no color to show, such as for a channel since removed. */
  color: Color | undefined;
}

/** A small square of color, like those beside the channels in the left panel. */
export default function Swatch({ color }: SwatchProps) {
  return (
    <Box
      sx={{
        width: 8,
        height: 8,
        borderRadius: "2px",
        flexShrink: 0,
        backgroundColor: color ? `rgb(${color.join(",")})` : "transparent",
      }}
    />
  );
}
