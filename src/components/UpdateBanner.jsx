// A newer build is live. Never reloads on its own — a reload mid-hole would
// throw away a score that has not been sent — so it says so and waits for
// Reload to be tapped. See lib/updateCheck for how "newer" is decided. Web only: a store
// build's code is inside the binary.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { checkForUpdate } from "../lib/updateCheck";
import { isNative } from "../lib/platform";

const EVERY_MS = 10 * 60_000;

export function UpdateBanner() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (isNative() || !import.meta.env.PROD) return undefined;
    let alive = true;
    const run = async () => { if (alive && await checkForUpdate()) setStale(true); };
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    const t = setInterval(run, EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  if (!stale) return null;
  return createPortal(
    <div role="status" style={{
      position: 'fixed', left: 12, right: 12, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 5rem)', zIndex: 950, maxWidth: 384, margin: '0 auto',
      display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderRadius: 16,
      background: '#111827', color: '#fff', fontSize: '14px', textAlign: 'left', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.25)',
    }}>
      <span style={{ flex: 1 }}>A new version is available.</span>
      <button type="button" onClick={() => window.location.reload()} style={{
        border: 0, borderRadius: 999, height: 36, padding: '0 16px', background: '#fff', color: '#111827',
        font: 'inherit', fontWeight: 700, cursor: 'pointer',
      }}>Reload</button>
    </div>,
    document.body,
  );
}
