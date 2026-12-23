import { Box, Button, Typography } from "@mui/material";
import { type ReactElement, useEffect, useState } from "react";
import type { TimelapseJob } from "../../job";
import type { JobResult } from "../../run-job";
import { downloadFile } from "../download";
import { formatBytes } from "../messages";
import VideoPreview from "./VideoPreview";

export interface ReadyVideoProps {
  job: TimelapseJob;
  result: JobResult;
  onDownload: () => void;
}

/** The finished video, to watch first and then save. Nothing is saved until Download is pressed. */
export default function ReadyVideo({ job, result, onDownload }: ReadyVideoProps): ReactElement {
  const { bytes, skipped } = result;
  const { width, height, fps, fileName } = job;

  // The player and the button share one url, which has to last as long as either can use it.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const created = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    setUrl(created);

    return () => URL.revokeObjectURL(created);
  }, [bytes]);

  return (
    <>
      {url && <VideoPreview url={url} expected={{ width, height, fps, frames: job.frames.length - skipped.length }} />}
      <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
        <Typography variant="body2" sx={{ flex: 1, color: "text.secondary", overflowWrap: "anywhere" }}>
          {fileName}, {formatBytes(bytes.length)}
        </Typography>
        <Button
          variant="contained"
          disabled={url === null}
          onClick={() => {
            if (url) {
              downloadFile(url, fileName);
              onDownload();
            }
          }}
        >
          Download
        </Button>
      </Box>
      {skipped.length > 0 && (
        <Typography variant="body2">Skipped, as they have no image in this area: T {skipped.join(", ")}</Typography>
      )}
      <Typography variant="caption" sx={{ color: "text.secondary" }}>
        If the downloaded video stops early in Windows' Media Player, open it in VLC or Windows Media Player Legacy.
      </Typography>
    </>
  );
}
