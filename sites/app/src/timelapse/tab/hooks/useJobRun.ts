import { useCallback, useEffect, useRef, useState } from "react";
import * as zarr from "zarrita";

import type { TimelapseJob } from "../../job";
import { type JobProgress, type JobResult, runJob } from "../../run-job";
import { createMp4Sink } from "../encoder";
import { failureMessage } from "../messages";
import { timeLeft } from "../time-left";

export type JobState =
  | ({ phase: "running"; timeLeft: string } & JobProgress)
  | ({ phase: "ready" } & JobResult)
  | { phase: "canceled" }
  | { phase: "failed"; message: string };

export interface JobRun {
  state: JobState;
  cancel: () => void;
}

/** Makes the job's video, starting at once. Leaving the page stops it. */
export function useJobRun(job: TimelapseJob): JobRun {
  const [state, setState] = useState<JobState>(() => {
    const progress: JobProgress = { done: 0, total: job.frames.length };

    return { phase: "running", ...progress, timeLeft: timeLeft(progress, 0) };
  });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    controllerRef.current = controller;
    // Once stopped, whatever the job still reports is no longer of interest.
    const report = (next: JobState): void => {
      if (!signal.aborted) {
        setState(next);
      }
    };

    const startedAt = performance.now();
    const run = async (): Promise<void> => {
      try {
        const sink = await createMp4Sink(job);
        const result = await runJob(job, {
          open: (url) => new zarr.FetchStore(url),
          sink,
          signal,
          onProgress: (progress) => {
            const elapsedSeconds = (performance.now() - startedAt) / 1000;
            report({ phase: "running", ...progress, timeLeft: timeLeft(progress, elapsedSeconds) });
          },
        });
        report({ phase: "ready", ...result });
      } catch (error) {
        report({ phase: "failed", message: failureMessage(error) });
      }
    };
    void run();

    return () => controller.abort();
  }, [job]);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    setState({ phase: "canceled" });
  }, []);

  return { state, cancel };
}
