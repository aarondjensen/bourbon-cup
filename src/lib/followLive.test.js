import { describe, it, expect } from "vitest";
import { noteLiveEdition, SEEN_LIVE_KEY } from "./defaultEdition";

const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
const DEF = "bc_2026";

describe("noteLiveEdition", () => {
  it("moves a phone still on the build's year", () => {
    expect(noteLiveEdition("bc_2027", "bc_2026", DEF, store())).toBe(true);
  });
  it("moves a phone when a new year is published", () => {
    expect(noteLiveEdition("bc_2028", "bc_2027", DEF, store({ [SEEN_LIVE_KEY]: "bc_2027" }))).toBe(true);
  });
  it("leaves a phone on the old year it went to browse", () => {
    expect(noteLiveEdition("bc_2027", "bc_2019", DEF, store({ [SEEN_LIVE_KEY]: "bc_2027" }))).toBe(false);
  });
  it("leaves a phone that had already gone elsewhere, the first time round", () => {
    expect(noteLiveEdition("bc_2027", "bc_2019", DEF, store())).toBe(false);
  });
  it("does nothing before the editions have loaded", () => {
    expect(noteLiveEdition("", "bc_2026", DEF, store())).toBe(false);
  });
  it("never moves when the move cannot be recorded — that would reload forever", () => {
    expect(noteLiveEdition("bc_2027", "bc_2026", DEF, { getItem: () => null, setItem: () => {} })).toBe(false);
  });
});
