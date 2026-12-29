import { describe, expect, it } from "vitest";

import { videoBlob } from "../../../src/timelapse/tab/download";

describe("videoBlob", () => {
  it("holds the whole file, in order, whatever the size of its pieces", async () => {
    const bytes = Uint8Array.of(1, 2, 3, 4, 5, 6, 7);

    for (const pieceBytes of [3, 7, 100]) {
      const blob = videoBlob(bytes, pieceBytes);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
      expect(blob.type).toBe("video/mp4");
    }
  });
});
