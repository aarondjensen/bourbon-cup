import { Component } from "react";
import { runningEntry } from "../lib/updateCheck";
import { reportError } from "../lib/errorReport";
import { BC, FS, ON_AMBER } from "../theme";

// ══════════════════════════════════════════════════════════════════
//  ErrorBoundary — friendly fallback instead of a blank white screen.
// ══════════════════════════════════════════════════════════════════
// Catches runtime errors anywhere in its child tree and renders a
// recoverable fallback. Wrap the main view in App.jsx with a KEYED
// boundary (<ErrorBoundary key={view}>) so that switching tabs remounts
// the boundary and clears the error automatically — a crashed view
// self-heals the moment the user navigates away.
//
// React's error-boundary API (getDerivedStateFromError / componentDidCatch)
// only exists on class components, which is the sole reason this isn't a
// function component like the rest of the app.
//
// Colors are read inline from the live `BC` theme object so the fallback
// respects dark/light mode. No team names or team colors appear here —
// this is neutral tournament chrome, safe across any year's config.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // Surface to devtools / Vercel logs. If external error reporting is
    // ever added (Sentry etc.), it would hook in here.
    console.error("[ErrorBoundary] Caught error in view:", error, errorInfo);
    reportError(error, { tags: { source: "error-boundary" } });
    // ── An owner that wants to know ──────────────────────────────
    // Optional, and only the Final Countdown uses it. A tab recovers by
    // being navigated away from; the television has nobody to navigate it,
    // so the countdown's boundary closes the countdown from here — which
    // clears the #countdown hash and is the only thing that stops a reload
    // landing straight back on the screen that just threw. See the portal
    // in components/Leaderboard.
    //
    // Guarded, because a handler that throws inside componentDidCatch would
    // replace a caught error with an uncaught one and take the tree it was
    // called to save.
    try { this.props.onError?.(error, errorInfo); } catch { /* keep the fallback */ }
  }

  // Everything somebody needs to be told about this crash, as one paste: the
  // error, which build was running, and when. The stack on screen can be read
  // aloud, but a text message to the director is how it will actually travel.
  copyDetails = async () => {
    const e = this.state.error;
    const text = [
      String(e?.stack || e?.message || e),
      `build: ${runningEntry() || "unknown"}`,
      `time: ${new Date().toISOString()}`,
      `ua: ${typeof navigator !== "undefined" ? navigator.userAgent : ""}`,
    ].join("\n");
    try { await navigator.clipboard.writeText(text); this.setState({ copied: true }); }
    catch { this.setState({ copied: false }); }
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        justifyContent: "center", padding: "40px 20px", minHeight: 300,
        textAlign: "center",
      }}>
        {/* Emoji-free warning mark (BC UI convention). Muted so it reads
            as reassuring, not alarming. */}
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none"
          style={{ marginBottom: 12, opacity: 0.6 }} aria-hidden="true">
          <path d="M12 3 L22 20 H2 Z" stroke={BC.t3} strokeWidth="1.6"
            strokeLinejoin="round" fill="none" />
          <line x1="12" y1="9.5" x2="12" y2="14" stroke={BC.t3}
            strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12" cy="16.8" r="1" fill={BC.t3} />
        </svg>
        <div style={{
          fontSize: FS.lead, fontWeight: 700, color: BC.t1,
          letterSpacing: 0.5, marginBottom: 6,
        }}>
          Something went wrong
        </div>
        <div style={{
          fontSize: FS.body, color: BC.t3, maxWidth: 300,
          lineHeight: 1.5, marginBottom: 20,
        }}>
          This screen hit an unexpected error. Try switching tabs, or reload the app.
        </div>
        <button onClick={() => window.location.reload()} style={{
          padding: "10px 20px", borderRadius: 8,
          background: BC.amber, border: "none",
          color: ON_AMBER, fontSize: FS.body, fontWeight: 700,
          cursor: "pointer", letterSpacing: 0.4,
        }}>
          Reload App
        </button>
        {(import.meta.env.DEV || this.props.showDetail) && this.state.error && (
          <button onClick={this.copyDetails} style={{
            marginTop: 10, padding: "10px 20px", borderRadius: 8, minHeight: 44,
            background: "transparent", border: `1px solid ${BC.bdr}`,
            color: BC.t2, fontSize: FS.body, fontWeight: 700, cursor: "pointer",
          }}>
            {this.state.copied ? "Copied" : "Copy details"}
          </button>
        )}
        {/* The message itself. Dev always shows it; production shows it only
            where the caller asked for it with `showDetail`.

            The top-level boundary in main.jsx asks for it, and that is
            deliberate. A crash in App's own body takes the whole tree with
            it, and the only place that error existed was a console nobody
            can open on a phone at a tee box — which is how a real fault
            reaches the director as "the app is black" and nothing more. On a
            sixteen-man private tournament, a stack on screen that can be read
            aloud or screenshotted is worth more than the tidiness of hiding
            it. The view-level boundaries keep the friendly message alone,
            because switching tabs already recovers those. */}
        {(import.meta.env.DEV || this.props.showDetail) && this.state.error && (
          <pre style={{
            marginTop: 20, padding: 10, background: BC.card,
            border: `1px solid ${BC.bdr}`, borderRadius: 6,
            fontSize: FS.small, color: BC.danger, maxWidth: 400,
            overflow: "auto", textAlign: "left",
            whiteSpace: "pre-wrap", fontFamily: "monospace",
            textTransform: "none", letterSpacing: 0,
          }}>
            {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
          </pre>
        )}
      </div>
    );
  }
}
