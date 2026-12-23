/** What a player reports once it has read a file's index. */
export interface PlayedVideo {
  width: number;
  height: number;
  /** In seconds. */
  duration: number;
}

/** What the file was made to be. */
export interface ExpectedVideo {
  width: number;
  height: number;
  frames: number;
  fps: number;
}

/**
 * What is wrong with the finished file, as the browser's own player sees it, or null when it is
 * as it was made. The length may be off by less than one frame, as players round it.
 */
export function checkVideo(expected: ExpectedVideo, played: PlayedVideo): string | null {
  if (played.width !== expected.width || played.height !== expected.height) {
    return `It plays at ${played.width} x ${played.height} pixels instead of ${expected.width} x ${expected.height}.`;
  }
  const framesOff = Math.abs(played.duration * expected.fps - expected.frames);
  // Just under 1, as a length that is a whole frame off can come out a hair less in floating point.
  if (!(framesOff < 0.99)) {
    const seconds = expected.frames / expected.fps;

    return `It lasts ${played.duration.toFixed(1)} s instead of ${seconds.toFixed(1)} s.`;
  }

  return null;
}
