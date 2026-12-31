// ══════════════════════════════════════════════════════════════════
//  errorReport — crashes and refused writes, sent somewhere a person looks.
// ══════════════════════════════════════════════════════════════════
//
// A crash on a tee box used to exist only on that phone, in a console nobody
// can open; the director heard "the app is black" and nothing else. This sends
// them to Sentry.
//
// OFF unless VITE_SENTRY_DSN is set at build time, and only in a production
// build — so a dev server, a test run and every build made before the DSN
// existed behave exactly as before. When it is on, the SDK is loaded with a
// dynamic import AFTER first paint, so nobody pays for it up front.
//
// What it will not send: no user identity, no IP (sendDefaultPii off), no
// request bodies, no breadcrumbs of what was typed or clicked — those can
// carry names and scores. What it does send is the stack, the build, the
// platform and a few tags. Sixteen men's golf scores are not telemetry.

const DSN = import.meta.env.VITE_SENTRY_DSN;
let sentry = null;
let starting = null;
const queue = [];

// Pure, so it is testable: what to strip from an event before it leaves.
export function scrubEvent(event) {
  if (!event) return event;
  delete event.user;
  if (event.request) { delete event.request.cookies; delete event.request.data; delete event.request.headers; }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.filter((b) => b.category !== "ui.input" && b.category !== "ui.click");
  return event;
}

export const reportingEnabled = (dsn = DSN, prod = import.meta.env.PROD) => !!dsn && !!prod;

export function initErrorReporting({ loader = () => import("@sentry/browser"), dsn = DSN, prod = import.meta.env.PROD, release, platform } = {}) {
  if (!reportingEnabled(dsn, prod) || starting) return starting;
  starting = loader().then((S) => {
    S.init({
      dsn,
      release,
      environment: "production",
      sendDefaultPii: false,
      tracesSampleRate: 0,
      beforeSend: scrubEvent,
      // Extension and third-party noise is not ours to fix.
      ignoreErrors: ["ResizeObserver loop", "Non-Error promise rejection captured"],
    });
    if (platform) S.setTag("platform", platform);
    sentry = S;
    while (queue.length) { const [e, ctx] = queue.shift(); send(e, ctx); }
  }).catch(() => { /* reporting must never be the thing that breaks the app */ });
  return starting;
}

function send(err, ctx) {
  try {
    sentry.withScope((scope) => {
      if (ctx?.tags) for (const [k, v] of Object.entries(ctx.tags)) scope.setTag(k, String(v));
      sentry.captureException(err instanceof Error ? err : new Error(String(err)));
    });
  } catch { /* same */ }
}

// Safe to call from anywhere, enabled or not. Before the SDK has loaded the
// report is held (capped), so an error during startup is not lost.
export function reportError(err, ctx) {
  if (!reportingEnabled()) return;
  if (sentry) return send(err, ctx);
  if (queue.length < 20) queue.push([err, ctx]);
}
