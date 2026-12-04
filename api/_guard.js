// Shared front door for the api/ handlers. A leading underscore keeps Vercel
// from counting it as a route.
//
// These endpoints spend credentials that are not the caller's: the director's
// GHIN login and two paid course-lookup keys. They were open to anyone with
// the URL, wildcard CORS and no limit, so a script could search the whole GHIN
// directory on the director's account, or hammer the login until GHIN locked
// it — mid-round, where nobody can fix it.
//
// Two things here, and only the second is real protection:
//  - CORS names the app's own origins instead of `*`. That stops OTHER WEBSITES
//    from using a visitor's browser as the caller; it does nothing to a script.
//  - A per-client rate limit. In-memory, so it is per warm instance and a
//    determined caller can slip past it by spreading across instances — it
//    stops loops and accidents, which is the realistic threat for sixteen men.
//
// Origins: the site, Vercel previews, the two Capacitor shells
// (`capacitor://localhost` on iOS, `https://localhost` on Android) and a local
// dev server. A request with no Origin header (same-origin GET, curl) passes
// CORS untouched.

const ALLOWED = [
  /^https:\/\/(www\.)?thebourboncup\.com$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^capacitor:\/\/localhost$/,
  /^https?:\/\/localhost(:\d+)?$/,
];

export const originAllowed = (origin) => !origin || ALLOWED.some((re) => re.test(origin));

const hits = new Map();

// Pure so it can be tested: records a hit and says whether it is over the line.
export function overLimit(key, { limit, windowMs, now = Date.now() }) {
  const fresh = (hits.get(key) || []).filter((t) => now - t < windowMs);
  fresh.push(now);
  hits.set(key, fresh);
  if (hits.size > 500) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  }
  return fresh.length > limit;
}

const clientKey = (req) =>
  String(req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();

// Returns true when the request has been answered and the handler must stop.
export function guard(req, res, { methods = "GET, OPTIONS", limit = 30, windowMs = 60_000, name = "api" } = {}) {
  const origin = req.headers?.origin;
  // Set before anything can return, so a refusal is readable by the browser
  // rather than looking like the network being down.
  if (origin && originAllowed(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(200).end(); return true; }
  if (!originAllowed(origin)) { res.status(403).json({ error: "Origin not allowed" }); return true; }
  if (overLimit(`${name}:${clientKey(req)}`, { limit, windowMs })) {
    res.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
    res.status(429).json({ error: "Too many requests — wait a minute and try again" });
    return true;
  }
  return false;
}
