import { describe, expect, it } from "vitest";
import { findOccurrence, findWordAt } from "../renderer/src/systems/interactions/editEntryPoint.js";

describe("edit entry point", () => {
  it("finds the word around an offset", () => {
    expect(findWordAt("alpha beta gamma", 7)).toEqual({ start: 6, end: 10, word: "beta" });
  });

  it("counts a click just past a word's last letter as that word", () => {
    expect(findWordAt("alpha beta", 10)).toEqual({ start: 6, end: 10, word: "beta" });
    expect(findWordAt("alpha beta", 5)).toEqual({ start: 0, end: 5, word: "alpha" });
  });

  it("returns null between words with no word next to the offset", () => {
    expect(findWordAt("a  b", 2)).toBeNull();
    expect(findWordAt("", 0)).toBeNull();
  });

  it("finds the n-th whole-word occurrence", () => {
    const text = "beta alphabeta beta";
    expect(findOccurrence(text, "beta", 0)).toBe(0);
    expect(findOccurrence(text, "beta", 1)).toBe(15);
    expect(findOccurrence(text, "beta", 2)).toBe(-1);
  });

  it("matches words inside markdown markup", () => {
    expect(findOccurrence("**beta** and beta", "beta", 0)).toBe(2);
  });
});
