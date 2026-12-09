import { expect, test } from "vitest";
import { isTextEntry } from "../src/hooks/useAxisNavigation";

test("Keys typed into a text field are not axis keys", () => {
  expect(isTextEntry({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
  expect(isTextEntry({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
  expect(isTextEntry({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget)).toBe(true);
  expect(isTextEntry({ tagName: "CANVAS", isContentEditable: false } as unknown as EventTarget)).toBe(false);
  expect(isTextEntry(null)).toBe(false);
});
