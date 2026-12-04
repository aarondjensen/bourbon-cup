// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { entryFromHtml, runningEntry, isStale, checkForUpdate } from "./updateCheck";

const html = (h) => `<html><script type="module" src="/assets/index-${h}.js"></script></html>`;
const docWith = (h) => new DOMParser().parseFromString(html(h), "text/html");

describe("updateCheck", () => {
  it("reads the entry chunk from html and from the DOM", () => {
    expect(entryFromHtml(html("abc123"))).toBe("/assets/index-abc123.js");
    expect(runningEntry(docWith("abc123"))).toBe("/assets/index-abc123.js");
    expect(entryFromHtml("<html></html>")).toBeNull();
  });
  it("is stale only when both are known and differ", () => {
    expect(isStale("/a", "/b")).toBe(true);
    expect(isStale("/a", "/a")).toBe(false);
    expect(isStale(null, "/b")).toBe(false);
    expect(isStale("/a", null)).toBe(false);
  });
  it("checkForUpdate compares against a fresh fetch and never throws", async () => {
    const ok = (body) => async () => ({ ok: true, text: async () => body });
    expect(await checkForUpdate({ doc: docWith("old"), fetchImpl: ok(html("new")) })).toBe(true);
    expect(await checkForUpdate({ doc: docWith("same"), fetchImpl: ok(html("same")) })).toBe(false);
    expect(await checkForUpdate({ doc: docWith("a"), fetchImpl: async () => { throw new Error("offline"); } })).toBe(false);
    expect(await checkForUpdate({ doc: docWith("a"), fetchImpl: async () => ({ ok: false }) })).toBe(false);
  });
});
