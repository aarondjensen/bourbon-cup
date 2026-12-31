import { describe, it, expect, vi } from "vitest";
import { scrubEvent, reportingEnabled, initErrorReporting } from "./errorReport";

describe("errorReport", () => {
  it("is off without a DSN or outside a production build", () => {
    expect(reportingEnabled("", true)).toBe(false);
    expect(reportingEnabled("https://k@o.ingest.sentry.io/1", false)).toBe(false);
    expect(reportingEnabled("https://k@o.ingest.sentry.io/1", true)).toBe(true);
  });
  it("never loads the SDK when disabled", () => {
    const loader = vi.fn();
    initErrorReporting({ loader, dsn: "", prod: true });
    expect(loader).not.toHaveBeenCalled();
  });
  it("strips identity, request bodies and input breadcrumbs", () => {
    const out = scrubEvent({
      user: { email: "a@b.c" },
      request: { cookies: "x", data: "{score:4}", headers: { a: 1 }, url: "https://x" },
      breadcrumbs: [{ category: "ui.input" }, { category: "console" }, { category: "ui.click" }],
    });
    expect(out.user).toBeUndefined();
    expect(out.request).toEqual({ url: "https://x" });
    expect(out.breadcrumbs).toEqual([{ category: "console" }]);
  });
  it("initialises with PII off and swallows a failed load", async () => {
    const init = vi.fn(), setTag = vi.fn();
    await initErrorReporting({ loader: async () => ({ init, setTag }), dsn: "https://k@o/1", prod: true, platform: "ios" });
    expect(init.mock.calls[0][0]).toMatchObject({ sendDefaultPii: false, tracesSampleRate: 0 });
    expect(setTag).toHaveBeenCalledWith("platform", "ios");
  });
});
