// A newer build is live. Never reloads on its own — a reload mid-hole would
// throw away a score that has not been sent — so it says so and waits to be
// tapped. See lib/updateCheck for how "newer" is decided. Web only: a store
// build's code is inside the binary.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BC, FONT, FS } from "../theme";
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
    <button
      onClick={() => window.location.reload()}
      style={{
        position: "fixed", left: "50%", top: "calc(8px + env(safe-area-inset-top, 0px))",
        transform: "translateX(-50%)", zIndex: 950, minHeight: 44,
        background: BC.card, color: BC.t1, border: `1px solid ${BC.amber}`, borderLeft: `4px solid ${BC.amber}`,
        borderRadius: 10, padding: "8px 14px", fontFamily: FONT, fontSize: FS.small, fontWeight: 700, cursor: "pointer",
      }}
    >New version ready — tap to refresh</button>,
    document.body,
  );
}
