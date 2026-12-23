import { Alert, Box } from "@mui/material";
import { type ReactElement, type SyntheticEvent, useState } from "react";
import { type ExpectedVideo, checkVideo } from "../video-check";

export interface VideoPreviewProps {
  /** The finished file's object url. */
  url: string;
  /** What the file was made to be, to check it against what the player finds. */
  expected: ExpectedVideo;
}

/** Plays the finished file, the same one Download saves, and warns when it is not as it was made. */
export default function VideoPreview({ url, expected }: VideoPreviewProps): ReactElement {
  const [warning, setWarning] = useState<string | null>(null);

  const onLoadedMetadata = ({ currentTarget }: SyntheticEvent<HTMLVideoElement>): void => {
    const { videoWidth: width, videoHeight: height, duration } = currentTarget;
    const problem = checkVideo(expected, { width, height, duration });
    setWarning(problem && `The video may not be right. ${problem}`);
  };

  return (
    <>
      <Box
        component="video"
        src={url}
        controls
        controlsList="nodownload"
        loop
        muted
        playsInline
        onLoadedMetadata={onLoadedMetadata}
        onError={() => setWarning("This browser could not play the video. You can still download it.")}
        sx={{ display: "block", width: "100%", height: "60vh", backgroundColor: "black" }}
      />
      {warning && (
        <Alert severity="warning" variant="outlined">
          {warning}
        </Alert>
      )}
    </>
  );
}
