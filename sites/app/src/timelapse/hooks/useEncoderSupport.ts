import { useEffect, useState } from "react";
import { type VideoSettings, canEncode } from "../encoder-config";

/** Whether the browser can encode the video. Null until it has answered, or when there is no video. */
export function useEncoderSupport(settings: VideoSettings | null): boolean | null {
  const [answer, setAnswer] = useState<{ key: string; supported: boolean } | null>(null);
  const key =
    settings &&
    JSON.stringify({
      width: settings.width,
      height: settings.height,
      fps: settings.fps,
      bitrate: settings.bitrate,
    } satisfies VideoSettings);

  useEffect(() => {
    if (key === null) {
      return;
    }
    let current = true;
    const report = (supported: boolean): void => {
      if (current) {
        setAnswer({ key, supported });
      }
    };
    // The browser rejects settings it finds invalid, so it can't encode those either.
    canEncode(JSON.parse(key)).then(report, () => report(false));

    return () => {
      current = false;
    };
  }, [key]);

  return answer && answer.key === key ? answer.supported : null;
}
