// ══════════════════════════════════════════════════════════════════
//  updateCheck — has a newer build been deployed since this page loaded?
// ══════════════════════════════════════════════════════════════════
//
// A phone that stays open (or gets restored from the background) all weekend
// keeps running the bundle it loaded, however many times it has been fixed
// since. The service worker cannot tell it: its own file never changes, and
// the app's code is hashed into the entry chunk's NAME. So compare names —
// the entry script this page runs against the one a fresh index.html asks for.
//
// Web only. The store builds carry their bundle inside the binary, where a
// deploy cannot reach them and there is nothing to compare.

const ENTRY = /\/assets\/index-[\w-]+\.js/;

// The entry chunk's path out of an index.html string, or null.
export const entryFromHtml = (html) => (String(html || "").match(ENTRY) || [null])[0];

// The entry chunk this page is running, from its own DOM.
export function runningEntry(doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return null;
  for (const s of doc.querySelectorAll("script[src]")) {
    const m = (s.getAttribute("src") || "").match(ENTRY);
    if (m) return m[0];
  }
  return null;
}

// Stale only when BOTH are known and differ. Unknown on either side (dev
// server, a proxy's error page) must read as "no update", never as one — a
// banner that cries wolf teaches people to ignore it.
export const isStale = (running, latest) => !!running && !!latest && running !== latest;

export async function checkForUpdate({ fetchImpl = fetch, doc } = {}) {
  const running = runningEntry(doc);
  if (!running) return false;
  try {
    const r = await fetchImpl("/", { cache: "no-store" });
    if (!r.ok) return false;
    return isStale(running, entryFromHtml(await r.text()));
  } catch {
    return false;
  }
}
