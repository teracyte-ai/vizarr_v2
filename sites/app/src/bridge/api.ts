/**
 * The paths and bodies of the host bridge's endpoints and events, described in
 * docs/host-bridge.md. Types only. Each handler validates the fields it reads.
 */
import type { ImageAspect, LoadInfo, StateMode } from "@biongff/vizarr";

export type BridgePath = "/source" | "/time" | "/example-data";

/** Request of POST /source. An omitted aspect means `reset`. */
export type SourceRequest = {
  url: string;
  viewState?: StateMode;
  channels?: StateMode;
  t?: StateMode | number;
  z?: StateMode | number;
};

/** Response body of POST /source. */
export type SourceResponse = {
  kept: ImageAspect[];
  reset: ImageAspect[];
};

/** Body of the /source event */
export type SourceEvent = {
  url: string;
  status: LoadInfo["status"];
  error?: string;
};

/** Body of the /time event. The user changed the timepoint in the viewer's own UI. */
export type TimeEvent = {
  t: number;
  tMax: number;
};

/** Request body of POST /example-data. */
export type ExampleData = {
  message: string;
};

/** Response body of POST /example-data. */
export type ExampleDataResponse = {
  received: string;
};
