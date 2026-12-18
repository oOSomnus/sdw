import { test, expect } from "vitest";
import { locate } from "./model";
test("re-anchor unique text after an insertion", () =>
  expect(locate("added old text", { quote: "old" })).toBe(6));
test("never guess a repeated or removed anchor", () => {
  expect(locate("a b a", { quote: "a" })).toBe(-1);
  expect(locate("a b a", { quote: "a", before: "b " })).toBe(4);
  expect(locate("removed", { quote: "old" })).toBe(-1);
});
