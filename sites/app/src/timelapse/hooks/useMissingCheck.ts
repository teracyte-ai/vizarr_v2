import { useCallback, useEffect, useMemo, useState } from "react";
import * as zarr from "zarrita";

import { findMissingTimepoints } from "../chunk-check";
import type { JobImage } from "../job";
import { type CheckPlan, type CheckStatus, planCheck } from "../missing-check";
import { ReadError, type ReadFailure } from "../stores";

/** How long the image, its plane and the channels must stay the same before a check starts, in milliseconds. */
const CHECK_DELAY = 400;

const NONE: ReadonlySet<number> = new Set();

export interface MissingCheck {
  status: CheckStatus;
  missing: ReadonlySet<number>;
  failure: ReadFailure | null;
  retry: () => void;
}

/** What a check found, or null when it failed, and which check it was. */
interface Answer {
  key: string;
  attempt: number;
  missing: ReadonlySet<number> | null;
  failure: ReadFailure | null;
}

/**
 * Finds the timepoints with no image. It checks again when the image, its Z plane, or the visible
 * channels change, and drops the check that was running.
 */
export function useMissingCheck(image: JobImage | null): MissingCheck {
  const key = useMemo(() => {
    const plan = image && planCheck(image);

    return plan && JSON.stringify(plan);
  }, [image]);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (key === null) {
      return;
    }
    const { url, ...request }: CheckPlan = JSON.parse(key);
    const controller = new AbortController();
    const { signal } = controller;

    const run = async (): Promise<void> => {
      let missing: ReadonlySet<number> | null = null;
      let failure: ReadFailure | null = null;
      try {
        missing = await findMissingTimepoints(new zarr.FetchStore(url), { ...request, signal });
      } catch (error) {
        if (!signal.aborted) {
          console.error("[vizarr] The check for missing images failed", error);
          failure = error instanceof ReadError ? error.failure : null;
        }
      }
      if (!signal.aborted) {
        setAnswer({ key, attempt, missing, failure });
      }
    };
    const timer = setTimeout(run, CHECK_DELAY);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  if (key === null) {
    return { status: "idle", missing: NONE, failure: null, retry };
  }
  // An answer to an earlier check says nothing about this one.
  if (answer?.key !== key || answer.attempt !== attempt) {
    return { status: "checking", missing: NONE, failure: null, retry };
  }

  return {
    status: answer.missing ? "done" : "failed",
    missing: answer.missing ?? NONE,
    failure: answer.failure,
    retry,
  };
}
