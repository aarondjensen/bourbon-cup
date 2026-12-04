import { describe, it, expect } from "vitest";
import { originAllowed, overLimit } from "./_guard.js";

describe("originAllowed", () => {
  it("accepts the site, previews, both native shells and local dev", () => {
    for (const o of [undefined, "https://thebourboncup.com", "https://www.thebourboncup.com",
      "https://bourbon-cup-abc.vercel.app", "capacitor://localhost", "https://localhost", "http://localhost:5173"]) {
      expect(originAllowed(o)).toBe(true);
    }
  });
  it("refuses other sites, including look-alikes", () => {
    for (const o of ["https://evil.example", "https://thebourboncup.com.evil.example", "http://thebourboncup.com"]) {
      expect(originAllowed(o)).toBe(false);
    }
  });
});

describe("overLimit", () => {
  it("trips after the limit and recovers when the window passes", () => {
    const o = { limit: 3, windowMs: 1000 };
    expect([1, 2, 3].map((n) => overLimit("k", { ...o, now: n }))).toEqual([false, false, false]);
    expect(overLimit("k", { ...o, now: 4 })).toBe(true);
    expect(overLimit("k", { ...o, now: 5000 })).toBe(false);
  });
  it("counts clients separately", () => {
    expect(overLimit("a", { limit: 1, windowMs: 1000, now: 1 })).toBe(false);
    expect(overLimit("b", { limit: 1, windowMs: 1000, now: 1 })).toBe(false);
  });
});
