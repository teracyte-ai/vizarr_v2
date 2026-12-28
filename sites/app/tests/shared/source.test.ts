import { describe, expect, it } from "vitest";

import { fieldOf } from "../../src/shared";

describe("fieldOf", () => {
  it("leaves out the query, which can change while the image stays the same", () => {
    expect(fieldOf("https://example.com/plate.zarr/B/2/0?token=a")).toBe(
      fieldOf("https://example.com/plate.zarr/B/2/0?token=b"),
    );
    expect(fieldOf("https://example.com/plate.zarr/B/2/0?token=a")).toBe("https://example.com/plate.zarr/B/2/0");
  });

  it("tells fields of view apart", () => {
    expect(fieldOf("https://example.com/plate.zarr/B/2/0")).not.toBe(fieldOf("https://example.com/plate.zarr/B/3/0"));
  });

  it("gives null for no source", () => {
    expect(fieldOf(null)).toBeNull();
  });
});
