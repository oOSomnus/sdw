import { test, expect } from "vitest";
import { locate } from "./model";
test("re-anchor unique text after an insertion", () =>
  expect(locate("added old text", { quote: "old" })).toBe(6));
test("never guess a repeated or removed anchor", () => {
  expect(locate("a b a", { quote: "a" })).toBe(-1);
  expect(locate("a b a", { quote: "a", before: "b " })).toBe(4);
  expect(locate("removed", { quote: "old" })).toBe(-1);
});
test("deleted quote never moves to a surviving copy with different context", () => {
  const anchor = { quote: "TOKEN", before: "red ", after: " cats" };
  expect(locate("red TOKEN cats; blue TOKEN dogs", anchor)).toBe(4);
  expect(locate("blue TOKEN dogs", anchor)).toBe(-1);
});
