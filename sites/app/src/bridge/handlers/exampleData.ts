/**
 * A temporary example of an endpoint in each direction, to copy when writing a real one. Remove it
 * together with the host's copy.
 */

import type { HostBridge } from "../hostBridge";
import { errorResult, isRecord } from "../protocol";

/** Serve POST /example-data, which echoes a message. */
export function serveExampleData(bridge: HostBridge): void {
  bridge.serve("POST", "/example-data", (body) => {
    if (!isRecord(body) || typeof body.message !== "string") {
      return errorResult(400, "invalid_body", "Expected a message");
    }
    console.debug("[bridge] example data from the host:", body.message);
    return { status: 200, body: { received: body.message } };
  });
}

/** Send the host the example message once. A host without the endpoint answers 404. */
export async function sendExampleData(bridge: HostBridge): Promise<void> {
  const reply = await bridge.request("POST", "/example-data", { message: "hello from vizarr" });
  console.debug("[bridge] example data reply from the host:", reply.status, reply.data ?? reply.error);
}
