import { useCallback, useEffect, useRef, useState } from "react";
import * as zarr from "zarrita";

import type { TimelapseJob } from "../../job";
import { type JobProgress, type JobResult, runJob } from "../../run-job";
import { createMp4Sink } from "../encoder";
import { failureMessage } from "../messages";

export type JobState =
  | ({ phase: "running" } & JobProgress)
  | ({ phase: "ready" } & JobResult)
  | { phase: "canceled" }
  | { phase: "failed"; message: string };

export interface JobRun {
  state: JobState;
  cancel: () => void;
}

/** Makes the job's video, starting at once. Leaving the page stops it. */
export function useJobRun(job: TimelapseJob): JobRun {
  const [state, setState] = useState<JobState>({ phase: "running", done: 0, total: job.frames.length });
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

    const run = async (): Promise<void> => {
      try {
        const sink = await createMp4Sink(job);
        const result = await runJob(job, {
          store: new zarr.FetchStore(job.levelUrl),
          sink,
          signal,
          onProgress: (progress) => report({ phase: "running", ...progress }),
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
