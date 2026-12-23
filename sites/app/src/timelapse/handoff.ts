import { type TimelapseJob, parseJob } from "./job";

/**
 * The new tab asks for its job and the frame answers. The tab is another window of this site, and
 * the job holds the image's address, so it goes from window to window. In the tab's url it would
 * end up in the browser's history, and storage is not shared with a frame inside another site.
 */
const READY = "vizarr-timelapse-ready";
const JOB = "vizarr-timelapse-job";
const RECEIVED = "vizarr-timelapse-received";

/** How long the frame waits for the new tab to load and take its job, in milliseconds. */
export const LAUNCH_TIMEOUT = 15_000;

/** How long the tab waits for its job, in milliseconds. */
export const RECEIVE_TIMEOUT = 5_000;

export type LaunchOutcome = "received" | "blocked" | "no-answer";

/** What the handoff uses of a window, so that tests can stand in for one. */
export type HandoffWindow = Pick<Window, "addEventListener" | "removeEventListener"> & {
  location: Pick<Location, "href" | "origin">;
};

/** Whether a message comes from the window expected, showing a page of this site. */
export function isFrom(event: Pick<MessageEvent, "source" | "origin">, source: unknown, origin: string): boolean {
  return event.source === source && event.origin === origin;
}

function kindOf(event: MessageEvent): unknown {
  return typeof event.data === "object" && event.data !== null ? event.data.type : undefined;
}

/**
 * Opens the new tab and hands it the job. Call it straight from the click, before any `await`, or
 * the browser's popup blocker stops the tab. Once the tab has its job nothing answers it any more,
 * so reloading it does not start the video again.
 */
export function launchJob(
  job: TimelapseJob,
  self: HandoffWindow & Pick<Window, "open"> = window,
): Promise<LaunchOutcome> {
  const { href, origin } = self.location;
  const tab = self.open(new URL("?view=timelapse", href).href, "_blank");
  if (!tab) {
    return Promise.resolve("blocked");
  }

  return new Promise((resolve) => {
    const finish = (outcome: LaunchOutcome): void => {
      clearTimeout(timer);
      self.removeEventListener("message", onMessage);
      resolve(outcome);
    };
    const onMessage = (event: MessageEvent): void => {
      if (!isFrom(event, tab, origin)) {
        return;
      }
      if (kindOf(event) === READY) {
        tab.postMessage({ type: JOB, job }, origin);
      } else if (kindOf(event) === RECEIVED) {
        finish("received");
      }
    };
    const timer = setTimeout(() => finish("no-answer"), LAUNCH_TIMEOUT);
    self.addEventListener("message", onMessage);
  });
}

/** The tab's side. Asks the window that opened it for the job. Null when none comes. */
export function receiveJob(
  self: HandoffWindow & { opener: Pick<Window, "postMessage"> | null } = window,
): Promise<TimelapseJob | null> {
  const { opener } = self;
  const { origin } = self.location;
  if (!opener) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const finish = (job: TimelapseJob | null): void => {
      clearTimeout(timer);
      self.removeEventListener("message", onMessage);
      resolve(job);
    };
    const onMessage = (event: MessageEvent): void => {
      if (isFrom(event, opener, origin) && kindOf(event) === JOB) {
        const job = parseJob(event.data.job);
        // Only a job that can be made is confirmed, or the card would say that it is being made.
        if (job) {
          opener.postMessage({ type: RECEIVED }, origin);
        }
        finish(job);
      }
    };
    const timer = setTimeout(() => finish(null), RECEIVE_TIMEOUT);
    self.addEventListener("message", onMessage);
    opener.postMessage({ type: READY }, origin);
  });
}
