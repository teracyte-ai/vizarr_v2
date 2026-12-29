import type { JobProgress } from "../run-job";

/**
 * How long the job still takes, in words, if the timepoints left take as long as those done so far.
 * The first two are read together, so the time to the first alone would give about twice too much.
 */
export function timeLeft({ done, total }: JobProgress, elapsedSeconds: number): string {
  if (done === total) {
    return "Finishing...";
  }
  if (done < 2) {
    return "Working out the time left...";
  }

  const seconds = (elapsedSeconds / done) * (total - done);
  const tens = Math.ceil(seconds / 10) * 10;
  if (tens < 60) {
    return `About ${tens} seconds left`;
  }
  const minutes = Math.round(seconds / 60);

  return `About ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
}
