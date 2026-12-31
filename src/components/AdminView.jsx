// ══════════════════════════════════════════════════════════════════
//  AdminView — everything the director owns.
// ══════════════════════════════════════════════════════════════════
//
// The roster, the rounds, the draw, the courses, the groups and tee sheet,
// the team names and colours, the tournament identity, the editions and the
// password. Four tabs, and between them every write in the app that a player
// on a tee box cannot make.
//
// ── Why it is a file of its own ───────────────────────────────────────
// It lived in App.jsx, where it was ~2,800 of that file's ~7,600 lines, and
// fifteen of sixteen people never open it. React.lazy needs a module
// boundary to split on, so this file IS the split: App loads it only when
// somebody taps Admin, and everybody else stops paying to download it.
//
// Nothing about the code changed in the move. This is a lift — the same
// functions in the same order, with the imports they were already using
// re-pointed one directory up. That was deliberate: the Formats tab
// auto-saves to the live tournament on every keystroke, so a refactor and a
// relocation in one commit would leave no way to tell which of them broke a
// write.
//
// ── The tee colours came too ──────────────────────────────────────────
// One map, one resolver, one ring rule, one component — and all four are
// used only by this screen, which is why they sit at the top of this file
// rather than in the shared theme. They were in App.jsx purely because
// AdminView was.

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { PlayerActivityPanel } from "./PlayerActivityPanel";
import { reportError, reportingEnabled } from "../lib/errorReport";
import {
  DEFAULT_FORMAT,
  FORMATS,
  HOLE_METHOD_DESCRIPTIONS,
  HOLE_METHOD_LABELS,
  HOLE_RULE_COUNTING,
  HOLE_RULE_FIXED,
  HOLE_SCORING_BEST_BALL,
  HOLE_SCORING_FORMAT,
  NASSAU_DEFAULT,
  SCORING_TYPE_MATCH,
  TOURNAMENT_LOCATION,
  TOURNAMENT_TITLE,
  allowanceDefaultFor,
  allowanceStartsOn,
  countingDefaultFor,
  countingNine,
  describeAllowance,
  describeFormOfPlay,
  describeHoleScore,
  formDefaultFor,
  formOfPlayLabel,
  formatCountsScores,
  formatUsesParPoints,
  formsFor,
  handicapModeFor,
  holeOptionsFor,
  holeRuleFor,
  isPointsPerHole,
  parPointsDefaultFor,
  parResultLabel,
  parResultsFor,
  resolveAllowance,
  resolveCounting,
  resolveFormOfPlay,
  resolveHoleMethod,
  resolveHolePoints,
  resolveParPoints,
  resolveScoring,
  US_STATES,
} from "../constants";
import {
  TOURNAMENT_ID,
  db,
  editionDocId,
} from "../firebase";
import {
  accountLabel,
  scrubRosterEmails,
  accountsUnreadable,
  isClaimed,
  linkPatch,
  linkableAccounts,
  loadAccountNames,
  membershipFor,
  membershipLabel,
  playerIsDirector,
  readAccessCode,
  setAccessCode,
  setDemoAccessCode,
  unlinkPatch,
} from "../lib/accounts";
import { playerCaptainSide, captainForSide } from "../lib/captains";
import {
  DEFAULT_TEE_INTERVAL,
  TEE_SLOTS, teeSlotCount,
  formatTeeTime,
  matchPlayers,
  parseTeeTime,
  stripAMPM,
} from "../lib/groups";
import {
  processLogo,
} from "../lib/logoBrand";
import {
  realPlayers,
} from "../lib/players";
import {
  resolveSealed, canUnseal, sealWarning, isConcealing, revealPending,
} from "../lib/reveal";
import {
  LOCK_FINAL,
  LOCK_OPEN,
  describeHiChangeImpact,
  lockedHiDrift,
  roundLockState,
} from "../lib/roundLocks";
import { amendNeedsRefresh, describeSettingValue } from "../lib/roundAmend";
import {
  MAX_ROUND_COUNT,
  clampRoundCount,
  resolveRoundCount,
  roundsBeyondCount,
} from "../lib/rounds";
import {
  holesEntered,
} from "../lib/scoreGuard";
import {
  SAVED,
  savedMessage,
  saveTextFile,
} from "../lib/fileSave";
import {
  exportFilename,
  scoresCsv,
} from "../lib/scoresExport";
import {
  MAX_HOUSE_ADDRESS, safeHouseUrl, tripDateFields, tripDatesError, tripDayOptions,
} from "../lib/tripInfo";
import {
  formatISODate,
} from "../lib/dates";
import {
  useConfirm,
} from "../lib/useConfirm";
import {
  useStableCallback,
} from "../lib/useStableCallback";
// The course lookup below is the other half of the /api problem lib/ghin
// describes: relative paths resolve inside the app bundle on the iOS build.
import {
  apiUrl,
  isNative,
} from "../lib/platform";
// The index is rendered through `fmtHI` wherever it is shown to a golfer: a
// plus handicap is stored negative, and "-2.1 → -1.8" in a tooltip is a
// number no golfer has ever written down.
import {
  fmtHI,
} from "../lib/ghin";
import {
  calcCH,
  calcCHForCourse,
  getEffectiveHI,
  lockedPlayerRow,
} from "../scoring";
import {
  ALPHA,
  BC,
  FONT,
  FS,
  ON_AMBER,
  playerNameColor,
  saveBtn,
  segThumb,
  segTrack,
} from "../theme";
import {
  courseFormSig,
  playerFormSig,
} from "../lib/formDirty";
import {
  CourseLibrary,
} from "./CourseLibrary";
import {
  EditionSwitcher,
} from "./EditionSwitcher";
import {
  GhinLinkButton,
  GhinSyncButton,
} from "./GhinLink";
import {
  MatchSetup,
} from "./MatchSetup";
import {
  ConfirmModal,
  Popup,
} from "./Popup";
import { DateRangeField } from "./DateRangePicker";
import {
  SegRule,
  SegmentedToggle,
  StickyTop,
} from "./ui";
import { LedgerAdmin } from "./Ledger";
import { BudgetAdmin } from "./Budget";
import { WinningsAdmin } from "./Winnings";
import {
  ledgerRows, ledgerTotals,
} from "../lib/ledger";

// ── Tee colours ───────────────────────────────────────────────────
// One map, one resolver, one ring rule, one component. There used to be two
// of each: this set, and a second copy inside AdminView with a shorter map
// and a differently-worded resolver. Both rendered on the same screen, so a
// "Championship" tee was navy in the tee picker and grey in the list of tee
// boxes three inches below it — the pickers knew seventeen names the list
// did not.
//
// Keys are matched whole first, then as substrings, so "Back Tees" finds
// `back` and "Blue/White" finds `blue`.
const TEE_COLORS = {
  black: "#2c2c2c", blue: "#2d8fd4", white: "#e8e8e8", gold: "#d4a843", red: "#9b2335",
  green: "#2d8a4e", silver: "#a8b2bd", yellow: "#e6c619", orange: "#e67e22", purple: "#7b2d8b",
  maroon: "#6b1c2a", navy: "#1b2a4a", teal: "#1a8a7a", tan: "#c4a86b", copper: "#b87333",
  bronze: "#cd7f32", champagne: "#f7e7ce", crimson: "#b22234", burgundy: "#800020",
  platinum: "#c0c0c0", pewter: "#8e8e8e", sand: "#c2b280", coral: "#ff7f50",
  tournament: "#1a1a2e", championship: "#1a1a2e", tips: "#1a1a2e", pro: "#2d8fd4",
  ladies: "#c0392b", senior: "#d4a843", forward: "#d4a843", back: "#1a1a2e", middle: "#e8e8e8",
};
// The colour of a tee nobody has named or coloured. A neutral mid-grey, so it
// reads as "unset" rather than as a thirty-third tee colour.
const TEE_UNSET = "#888888";
const resolveTeeColor = (tee, index = 0) => {
  const key = (tee?.name || "").toLowerCase().trim();
  if (TEE_COLORS[key]) return TEE_COLORS[key];
  for (const [word, clr] of Object.entries(TEE_COLORS)) if (key.includes(word)) return clr;
  const c = tee?.color || "";
  if (c && c !== "#000" && c !== "#000000" && c !== "black") return c;
  return key || c ? ["#5b8fb9","#8b5e3c","#6b7b3a","#8e44ad","#2e86ab","#a84632"][index % 6] : TEE_UNSET;
};
// Computed, not listed. The old code carried two hand-maintained arrays of
// "which hexes count as pale" and "which count as dark" — seventeen literals
// that silently failed on any colour a director picked themselves. Perceived
// luminance answers the same question for every colour there is.
const isPaleTee = (hex) => {
  const h = String(hex).replace("#", "");
  if (h.length < 6) return false;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};
// A swatch has to separate from the card behind it, and the two ways that
// fails pull opposite ways: a white or silver tee dissolves into light mode,
// a black one into dark. So the ring runs against the fill's own luminance.
// `active` overrides both with the theme's brightest ink — which is why it is
// BC.t1 and not ON_ACCENT: on the light card a white ring is no ring.
const teeRing = (color, active) =>
  active ? BC.t1 : isPaleTee(color) ? `#000000${ALPHA.hair}` : `#ffffff${ALPHA.line}`;
// `round` is the tee PICKER's affordance (a ball you tap); square is the
// swatch that labels a row. Same colour, same ring, different silhouette.
const TeeSwatch = ({ tee, index = 0, size = 12, round = false, active = false }) => {
  const color = resolveTeeColor(tee, index);
  return (
    <span title={tee?.name || undefined} style={{
      display: "inline-block", width: size, height: size, flexShrink: 0,
      borderRadius: round ? "50%" : 3, background: color,
      border: `${round ? 2 : 1}px solid ${teeRing(color, active)}`,
      boxSizing: "border-box",
    }} />
  );
};

// ── Admin View ──

// ── Round form comparison ──────────────────────────────────────────────
// The Formats tab auto-saves by diffing the form against Firestore, so both
// sides have to resolve their defaults identically or the tab would write
// on every visit. This mirrors scoring.getRoundHandicapMode, which reads the
// same default off the FORMAT — it used to be `round === 4 ? "full"`, a
// stand-in for "round 4 is the Team Best Ball round" that stopped being true
// the moment a director moved the format somewhere else.
const defaultHandicapMode = (format) => handicapModeFor(format);

// Blank entries are absences, not values: an override the director typed
// and then cleared has to compare equal to one that was never set, or the
// form would stay permanently "dirty" and rewrite itself forever.
const liveEntries = (map) =>
  Object.entries(map || {})
    .filter(([, v]) => v !== "" && v != null)
    .map(([k, v]) => [k, String(v)])
    .sort(([a], [b]) => a.localeCompare(b));

const sameRoundMap = (a, b) => JSON.stringify(liveEntries(a)) === JSON.stringify(liveEntries(b));

// The round's own settings, flattened to a comparable string. Kept apart
// from the two per-round maps because each lives in its own Firestore
// document and they echo back independently. `course_id` is deliberately
// absent — it is set in the Courses tab and only rides along on the write
// so a round save cannot drop it.
const roundSettingsSignature = (r) => JSON.stringify([
  r.format, r.handicap_mode, r.date, r.tee_time, r.scoring_type, r.hole_scoring,
  r.nassau_front, r.nassau_back, r.nassau_overall, r.allowance, r.counting_scores,
  r.hole_points, r.par_points, r.sealed, r.uniform_tee,
]);

// The handicap allowance, normalized to the shape the round's FORMAT calls
// for. Both sides of the diff go through this, which is what stops a stale
// low/high pair left behind by a format change from reading as an edit — and
// what lets a round that has never been saved compare equal to its own
// recommended default, so merely opening a round does not write to it.
const roundAllowance = (format, raw) => {
  const a = resolveAllowance(format || DEFAULT_FORMAT, raw);
  if (!a.enabled) return { enabled: false };
  return a.split
    ? { enabled: true, low: a.low, high: a.high }
    : { enabled: true, pct: a.pct };
};

// Team Best Ball's counting scores, normalized the same way and for the same
// reason: `null` on every format that doesn't count, so switching away from
// Team Best Ball drops the counts rather than leaving them to read as an edit
// on a format that has no use for them.
// Stored as the 18-hole array the engine reads, wrapped in the `holes` key the
// document uses. Null on a format that doesn't count, so switching away from
// Team Best Ball drops the counts instead of leaving them to read as an edit
// on a format with no use for them.
const roundCounting = (format, raw) => {
  const counts = resolveCounting(format || DEFAULT_FORMAT, raw);
  return counts ? { holes: counts } : null;
};

// What the blackout switch OPENS AT on a round that has never carried it —
// on for the one format the reveal exists for, off for every other. See
// lib/reveal.js.
//
// Unlike the allowance and the counting scores above, this one is deliberately
// NOT applied to both sides of the auto-save diff. Those are read back through
// their normalizer everywhere they matter, so an unwritten default is a real
// default. This isn't: the leaderboard reads `sealed` off the round DOCUMENT,
// and a default that only exists inside a form the field never opens is not a
// default, it is a form that disagrees with the board. So the seeded value
// lands on the form, differs from the empty document, and is written — which
// is also what makes the switch mean something the first time a director
// looks at it.
//
// `final` is the guard on the other end: a round already in the books seeds
// OFF, so opening a finished tournament's Formats tab can never black out a
// result the field has already seen. It only applies to the SEED — once the
// flag is stored the stored value wins, which is what keeps a sealed round
// from un-sealing itself the moment it is finalized. The reveal happens after
// the round is over; that is the entire point of it.
// One rule, now shared with the board that reads it — see resolveSealed in
// lib/reveal. It used to live here as well, which is how a form and a
// scoreboard came to disagree about what an unwritten flag meant.
const roundSealedSeed = (format, raw, final) => resolveSealed(format, raw, final);

// Hole values, normalized the same way, and only on a round that is actually
// settled hole by hole — a Match or Total round has no hole values to store.
const roundHolePoints = (scoringType, raw) =>
  isPointsPerHole(scoringType) ? resolveHolePoints(raw) : null;

// The points-against-par table, on the two formats that have one. Null
// everywhere else, for the same reason the counts are: a table left behind by
// a format change would read as an edit on a format with no use for it — and
// Stableford's rungs are not Tilt's, so carrying one into the other would be
// worse than useless.
const roundParPoints = (format, raw) => resolveParPoints(format, raw);

// The round's hole-scoring method, normalized against what its format actually
// offers, so switching away from a format that HAD a menu cannot leave a
// concrete method behind to read as an edit on one that doesn't.
//
// A format with no menu normally stores the legacy "format" — "its own rule" —
// with ONE exception: a best-ball override that arrived on such a format is
// kept verbatim. That is what a pre-split `scoring_type: "team"` document
// resolves to, and it is actively scoring the round; normalizing it away would
// silently re-score a stored round the moment a director looked at it.
const roundHoleScoring = (format, raw) => {
  const chosen = resolveHoleMethod(format || DEFAULT_FORMAT, raw);
  if (chosen) return chosen;
  return raw === HOLE_SCORING_BEST_BALL ? HOLE_SCORING_BEST_BALL : HOLE_SCORING_FORMAT;
};

// Everything the Formats tab owns for one round.
const roundSignature = (r) => JSON.stringify([
  roundSettingsSignature(r), liveEntries(r.ch_overrides), liveEntries(r.tee_assignments),
]);

// ── What a match is WORTH ──────────────────────────────────────────────
// The fields scoring.js reads LIVE over a final round's snapshot, and so the
// only ones whose edit moves a leaderboard the field has already been shown
// (getRoundHolePoints and its neighbours — see "WHAT IS FROZEN" in scoring).
// Handicaps, allowance, tees and the course come off the snapshot and move
// nothing until a recalculate; format and the two scoring axes are refused on
// a final round outright. Everything else on the form — the date, the tee
// times, the seal — was never a price at all.
const PRICING_FIELDS = ["nassau_front", "nassau_back", "nassau_overall", "hole_points", "par_points", "counting_scores"];
const pricingSignature = (r) => JSON.stringify(PRICING_FIELDS.map(k => r?.[k] ?? null));

// Adopt a whole per-round document map, optionally holding one round's
// existing slice — see the hydration effects for when that applies.
const adoptRoundMap = (incoming, holdRound) => (prev) => {
  const next = { ...incoming };
  if (holdRound != null && prev[holdRound] !== undefined) next[holdRound] = prev[holdRound];
  return next;
};

// `round` when the arriving slice is exactly what our own last write sent
// for it, otherwise null. Anything else — another director, an edition
// switch — is a value we do not have and must adopt.
const echoedSlice = (written, round, key, incomingSlice) =>
  written && written.round === round && sameRoundMap(written.payload[key], incomingSlice)
    ? round : null;

// ── Rounds form section heading ──
// The round form asks the director six separable questions, and until they
// were grouped it read as one undifferentiated column of gold labels — FORMAT,
// TEE TIMES, COUNTING, SCORING, POINTS, HANDICAP — with nothing to say which
// belonged together or in what order they applied. Worse, two of those labels
// ("SCORING", "POINTS") named the same decision from different angles.
//
// So: a rule and a heading per group, in the order a round is actually
// decided — what is being played, how a hole is scored, how those holes
// settle, what is at stake, what strokes are given, and finally who plays.
// The names are the Rules of Golf's own where golf has one: "form of play" is
// genuinely the term for the match-vs-medal choice, and Medal, Nassau and
// Allowance are already how this app and the tournament's own sheets talk.
//
// `hint` carries the one-line "what does this section decide?" so the controls
// underneath don't each have to re-explain themselves.
//
// The six headings are the same six on every format — a form whose shape moves
// with the format cannot be learned — but what sits UNDER them follows from the
// format, and a section with nothing left to ask states its answer instead of
// going blank. That is the rule the sections are written to: never ask a
// question the format has already answered (Double Dot was being asked whether
// it was a Best Ball round), and never leave one answered off-screen (Medal's
// unit, and the format's recommended allowance, both lived in `title`
// tooltips — which a phone never shows).
// The Formats tab's player grid: name | HI | Round CH | tee | delta. Declared
// once because the header row, and every player row under it, have to agree —
// they were built from the same template string in three places, which is how
// the header and the rows drifted apart the last time a column moved.
// The name column is CAPPED rather than greedy. As `1fr` it swallowed every
// spare pixel in the card, so "Dave R" sat alone at the left with the width of
// a thumb between it and his index — the columns were a table only on the two
// longest names in the field. minmax(0, …) still lets it give way first on a
// narrow phone, so the cap costs nothing where there is no room to spare.
const ROUND_PLAYER_COLS = "minmax(0, 140px) 34px 58px 32px 22px";

// A rule and a name, nothing else. Each of these used to carry a sentence
// underneath it — "How each side's number for a hole is arrived at." under a
// heading reading HOLE SCORING — and six of them stacked down the round form,
// pushing the controls they were describing off the screen.
// Always a divider now. There was a `first` variant that dropped the rule and
// the spacing, for the one heading that opened the card — that heading is gone
// (the round pills above it already name the round), so every remaining one is
// separating a group of settings from the group before it.
function RoundSectionHeading({ children, badge = null }) {
  return (
    <div style={{ marginTop: 14, marginBottom: 8, paddingTop: 12, borderTop: `1px solid ${BC.bdr}` }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
        fontSize: FS.label, fontWeight: 800, letterSpacing: 1.4, color: BC.gold,
      }}>
        <span style={{ minWidth: 0 }}>{children}</span>
        {badge}
      </div>
    </div>
  );
}

// ── The closing round, not being held back ─────────────────────────
// The drawing of `sealWarning` (lib/reveal), which owns when this is true and
// why it is a backstop rather than something a director meets.
//
// A label and a tooltip, in that order, and no sentence under the switch:
// the row it sits on already names what is off, and the section below it is
// the control that turns it back on.
function SealOffWarning() {
  return (
    <span
      title="Team Best Ball is the round the reveal exists for. With this off, every score in it is live on the leaderboard as it is posted."
      style={{
        flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 4,
        padding: "2px 7px 3px", borderRadius: 999,
        background: `${BC.danger}${ALPHA.tint}`, border: `1px solid ${BC.danger}`,
        color: BC.danger, fontSize: FS.micro, fontWeight: 800, letterSpacing: 0.8,
      }}
    >
      <span aria-hidden="true">⚠</span> SHOWN LIVE
    </span>
  );
}

// ── CH Delta Popup ── shows stroke change when tee or index changes
function ChDeltaBadge({ delta }) {
  if (delta === undefined || delta === null || delta === 0) return null;
  const up = delta > 0;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 1,
      fontSize: FS.label, fontWeight: 800,
      color: up ? BC.green : BC.danger,
      animation: "fadeIn 0.2s ease",
    }}>
      {up ? "▲" : "▼"}{Math.abs(delta)}
    </span>
  );
}

// Which export is running, for the button that shows it. A round number is
// itself; this is the all-rounds one. A string rather than null because null
// is "nothing is running", and the two have to be tellable apart.
const EXPORT_ALL = "all";

export function AdminView({ user, tPlayers, memberships, onSetDirector, onSetCaptain, editionId, isDemoAdmin = false, tRounds, courses, matches, onAddPlayer, onUpdatePlayer, onRemovePlayer, onAddCourse, onSetRound, onSetMatch, holeData, onDiscardRoundScores, teams, teamNames, onSaveTeamNames, brand, onSaveBranding, tournamentName, tournamentLocation, roundCount, tournamentRounds, onSaveTournament, hcpOverridesFromDb, teeAssignmentsFromDb, groupsFromDb, onSaveGroups, notify, roundLocks, payments, duesAmount, onLogPayment, onDeletePayment, onSaveDues, onSetPlayerDues, onOpenFinalize, onRecalculateRound, finalizeRound, currentRound, finalizeReady, trip, onSaveTrip, startDate, endDate, budgetLines, onSaveBudgetLine, onDeleteBudgetLine, ctpData, buyIns, skinsPot }) {
  const [tab, setTab] = useState("players");
  // Which half of the $ tab. Budget leads because it is the half a director
  // fills in first — you cannot say what to charge until you know what the
  // weekend costs.
  const [moneyTab, setMoneyTab] = useState("budget");
  const [editTeamNames, setEditTeamNames] = useState({ A: "", B: "" });
  const [editingTeam, setEditingTeam] = useState(null);
  // Themed confirmations (replaces window.confirm). Host rendered at the
  // bottom of this view; `confirm(...)` returns a Promise<boolean>.
  const { confirm, confirmModal } = useConfirm();

  useEffect(() => {
    setEditTeamNames({ A: teamNames.A, B: teamNames.B });
  }, [teamNames]);

  // ── Team brand colors (bc_settings/branding) ──
  // Editable hex per team, seeded from the saved branding doc. Empty = fall
  // back to the constants/theme default. Uploading a logo runs the same
  // extractor the theme uses (lib/logoBrand) and drops the dominant color in.
  const [brandEdit, setBrandEdit] = useState({ A: "", B: "" });        // hex color per team
  const [brandLogoEdit, setBrandLogoEdit] = useState({ A: null, B: null }); // uploaded logo data URL per team
  const [brandBusy, setBrandBusy] = useState(null); // team id mid-extraction
  // The house, seeded from what is STORED rather than from the normalized
  // form: a link lib/tripInfo would refuse still has to be visible in the
  // box so the director can see what they pasted and fix it.
  // The trip's first and last day — the SOURCE OF TRUTH for every date in
  // the app (see lib/tripInfo). Seeded from what is stored, never from a
  // fallback, so an end date the director has not filled in yet stays an
  // empty box rather than quietly becoming the start date.
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editHouseName, setEditHouseName] = useState("");
  const [editHouseUrl, setEditHouseUrl] = useState("");
  const [editHouseAddress, setEditHouseAddress] = useState("");
  const [editTournamentName, setEditTournamentName] = useState(tournamentName || "");
  const [editTournamentLocation, setEditTournamentLocation] = useState(tournamentLocation || "");
  // Seeded from the RESOLVED count, not the raw setting, so an edition that
  // predates the field opens showing the four rounds it already has rather
  // than an empty box.
  const [editRoundCount, setEditRoundCount] = useState("");
  // The input always starts empty and always means "the NEW one" — unlike
  // its neighbours it is never seeded from the saved value, because typing
  // over a pre-filled password is how you change it by accident. The
  // current code is shown beside it, plainly.
  const [editAccessCode, setEditAccessCode] = useState("");
  const [savedAccessCode, setSavedAccessCode] = useState(null);
  const [accessCodeError, setAccessCodeError] = useState("");
  // Until the read comes back, both codes are unknown — which is not the
  // same as absent. Without this the card would spend its first frames
  // saying "None", i.e. telling a director the tournament has no password.
  const [accessCodeLoaded, setAccessCodeLoaded] = useState(false);
  // The reviewer's code. Same document and deliberately the same card — two
  // codes on two panels is how one of them gets forgotten when somebody
  // rotates the other.
  const [editDemoCode, setEditDemoCode] = useState("");
  const [savedDemoCode, setSavedDemoCode] = useState(null);
  // Whether either Save has anything to save, which is what lights it gold.
  // Neither field is ever seeded from the saved value, so BLANK IS THE
  // RESTING STATE, not an edit — a card sitting untouched on a tournament
  // that has a password must not look like it is holding one. Typing the
  // code that is already stored is not a change either.
  //
  // The button stays live while it is unlit, because saving blank is still
  // how a code is taken off, and that is now the only route to it.
  const accessCodeDirty = editAccessCode.trim() !== "" && editAccessCode.trim() !== (savedAccessCode || "");
  const demoCodeDirty = editDemoCode.trim() !== "" && editDemoCode.trim() !== (savedDemoCode || "");
  const loadAccessCode = useCallback(async () => {
    const res = await readAccessCode();
    setSavedAccessCode(res.ok ? res.code : null);
    setSavedDemoCode(res.ok ? res.demoCode : null);
    setAccessCodeError(res.ok ? "" : res.error);
    setAccessCodeLoaded(true);
  }, []);
  // Read once when the panel mounts rather than behind a Show button. The
  // codes are the two things on this card a director opens it to look up,
  // and a control that hides them from the one person allowed to read them
  // is protecting nothing: the rules already refuse everybody else, and a
  // shoulder-surfer is inside an Admin tab that can rewrite the draw.
  // Skipped for a demo administrator, whose read `bc_secrets` refuses — the
  // card is not drawn for them either.
  useEffect(() => { if (!isDemoAdmin) loadAccessCode(); }, [isDemoAdmin, loadAccessCode]);
  useEffect(() => { setEditStartDate(tripDateFields({ start_date: startDate }).start); }, [startDate]);
  useEffect(() => { setEditEndDate(tripDateFields({ end_date: endDate }).end); }, [endDate]);
  useEffect(() => { setEditHouseName(trip?.house_name || ""); }, [trip?.house_name]);
  useEffect(() => { setEditHouseUrl(trip?.house_url || ""); }, [trip?.house_url]);
  useEffect(() => { setEditHouseAddress(trip?.house_address || ""); }, [trip?.house_address]);
  useEffect(() => { setEditTournamentName(tournamentName || ""); }, [tournamentName]);
  useEffect(() => { setEditTournamentLocation(tournamentLocation || ""); }, [tournamentLocation]);
  useEffect(() => {
    setEditRoundCount(String(resolveRoundCount({ roundCount, tRounds, matches, roundLocks })));
  }, [roundCount, tRounds, matches, roundLocks]);
  // The player sheet opens with a signature of what it was seeded from, and
  // carries it until it closes: eleven fields, four of them written by the
  // GHIN link rather than typed, are not a comparison worth writing inline at
  // the button. `orig` is form state, never saved — doSave writes named
  // fields. See lib/formDirty.
  // Which side this roster row captains, or null. Off the MEMBERSHIP, like
  // the crown and for the same reason — see lib/captains.
  const captainOf = (p) => playerCaptainSide(memberships, p, editionId, membershipFor);
  const seedPlayerForm = (form) => ({ ...form, orig: playerFormSig(form) });
  // What the tournament card would write, against what is stored — compared
  // AS THE SAVE WOULD WRITE IT, which is not the same as what is typed. An
  // emptied name falls back to its constant, so a cleared box is not a
  // change; an emptied round count falls back to the DEFAULT, so on an
  // edition running five rounds it is one, and the button says so.
  const savedRoundCount = resolveRoundCount({ roundCount, tRounds, matches, roundLocks });
  const tournamentDirty = (
    (editTournamentName.trim() || TOURNAMENT_TITLE) !== (tournamentName || TOURNAMENT_TITLE)
    || (editTournamentLocation.trim() || TOURNAMENT_LOCATION) !== (tournamentLocation || TOURNAMENT_LOCATION)
    || clampRoundCount(editRoundCount) !== savedRoundCount
    || editStartDate !== tripDateFields({ start_date: startDate }).start
    || editEndDate !== tripDateFields({ end_date: endDate }).end
  );
  // The house. Its link and its address are trimmed on the way to the database
  // and its name is not, so each is compared the way it is written.
  const houseDirty = (
    editHouseName !== (trip?.house_name || "")
    || editHouseUrl.trim() !== (trip?.house_url || "").trim()
    || editHouseAddress.trim() !== (trip?.house_address || "").trim()
  );
  // ── The backup ────────────────────────────────────────────────
  // Admin → Event → Export. Everybody's cards as a CSV shaped like the ALL
  // SCORES tab of the workbook this app replaced, so that if Firestore is
  // unreachable on the Saturday the tournament can be finished on a laptop in
  // a spreadsheet everybody already knows how to read. See lib/scoresExport
  // for the layout and why it is copied rather than designed.
  //
  // `round` is null for the button that exports the lot.
  //
  // Read-only, so there is nothing here to confirm and nothing to undo — the
  // one button on this tab that cannot leave the tournament worse than it
  // found it.
  // `null` is idle and EXPORT_ALL is the every-round button, which is why the
  // sentinel is a string rather than the null that reads more naturally: the
  // all-scores export has to be distinguishable from nothing happening, or
  // the button sits there showing its own progress before anybody taps it.
  const [exporting, setExporting] = useState(null);
  const exportScores = async (round) => {
    // The export takes a moment on a decade-old edition, and a second tap
    // would hand the director two copies of the same file.
    if (exporting != null) return;
    // ── A sealed round does not leave quietly ────────────────────────
    // The blackout is enforced by subtracting scores at the source, and this
    // tab is one of the two the subtraction deliberately does not reach — a
    // director has to be able to type both sides' cards. That exemption was
    // written for a SCREEN. A file is a different thing: it persists, it goes
    // to a downloads folder or a share sheet, and it does it on the one
    // evening the director is most likely to be mirroring their screen to a
    // television in front of the whole field.
    //
    // So the round is not withheld — a backup missing Round 4 is a broken
    // backup, and this file is the answer to the Saturday Firestore cannot be
    // reached, which is the day the closing round most needs recovering — but
    // it is never handed over silently. Named, confirmed, then exported.
    //
    // It is now the ONLY place in the app that will put the other side's
    // sealed numbers in front of a director, and that is deliberate rather
    // than left over: the Scoring tab's padlocked pill used to be the other
    // one, and it was removed because a screen is read in a room. A file is
    // not. It is asked for by name, it lands in a downloads folder, and the
    // only reason to open it is the one this button exists for.
    const sealedIn = (round == null ? tournamentRounds : [round])
      .filter(r => isConcealing((tRounds || []).find(t => t.round_number === r)));
    if (sealedIn.length) {
      const which = sealedIn.length === 1 ? `Round ${sealedIn[0]}` : `Rounds ${sealedIn.join(", ")}`;
      const ok = await confirm({
        eyebrow: "Export",
        title: `${which} ${sealedIn.length === 1 ? "is" : "are"} sealed`,
        message: [
          `This file will contain ${sealedIn.length === 1 ? "its" : "their"} scores — both sides, every hole — before the room has been shown them.`,
          "",
          "Fine as your own backup. Not something to open in front of anybody, or to leave on a screen that is being mirrored.",
        ].join("\n"),
        confirmLabel: "Export anyway",
        destructive: true,
      });
      if (!ok) return;
    }
    setExporting(round == null ? EXPORT_ALL : round);
    try {
      const csv = scoresCsv({
        rounds: round == null ? tournamentRounds : [round],
        players: tPlayers,
        holeData,
        courses,
        tRounds,
        roundLocks,
        // The documents rather than this screen's editing copies of them: an
        // export is a backup of what is STORED, and the Formats tab's in-flight
        // state is not that yet.
        chOverrides: hcpOverridesFromDb,
        teeAssignments: teeAssignmentsFromDb,
      });
      const what = round == null ? "All scores" : `Round ${round}`;
      const status = await saveTextFile({
        name: exportFilename({ tournamentName: tournamentName || TOURNAMENT_TITLE, round }),
        text: csv,
        native: isNative(),
      });
      const msg = savedMessage(status, what);
      // A share sheet dismissed and a share sheet completed both say nothing;
      // anything else is worth a word, and a failure has to be one somebody
      // notices, because a backup nobody knows didn't happen is the worst of
      // the outcomes here.
      if (msg) notify?.(msg, status === SAVED.failed ? "error" : "success");
    } finally {
      setExporting(null);
    }
  };

  // Rounds the schedule would hold on to at the number CURRENTLY TYPED, so
  // the hint answers while the director is still typing rather than after
  // they save and wonder why the pills did not change.
  const heldRounds = roundsBeyondCount({
    roundCount: clampRoundCount(editRoundCount), tRounds, matches, roundLocks,
  });
  useEffect(() => {
    setBrandEdit({ A: brand?.teamA?.color || "", B: brand?.teamB?.color || "" });
    setBrandLogoEdit({ A: brand?.teamA?.logo || null, B: brand?.teamB?.logo || null });
  }, [brand]);
  const isHex = (h) => /^#[0-9a-fA-F]{6}$/.test((h || "").trim());
  const brandSwatch = (tid) => (isHex(brandEdit[tid]) ? brandEdit[tid].trim() : (tid === "A" ? BC.teamA : BC.teamB));
  // Importing a logo both stores the (downscaled) image AND seeds the team
  // color from its dominant hue — one upload configures both.
  const pickLogo = async (tid, file) => {
    if (!file) return;
    setBrandBusy(tid);
    try {
      const { color, logo } = await processLogo(file);
      setBrandEdit(b => ({ ...b, [tid]: color }));
      setBrandLogoEdit(l => ({ ...l, [tid]: logo }));
    } catch { notify?.("Could not read that image", "error"); }
    setBrandBusy(null);
  };
  const brandKey = (tid) => (tid === "A" ? "teamA" : "teamB");
  const savedBrand = (tid) => brand?.[brandKey(tid)] || null;
  const teamBrandDoc = (tid) => {
    const color = isHex(brandEdit[tid]) ? brandEdit[tid].trim() : null;
    const logo = brandLogoEdit[tid] || null;
    return (color || logo) ? { color, logo } : null;
  };
  // The name a card would save: blank falls back to the current name rather
  // than wiping it, so an emptied box is not a change.
  const pendingTeamName = (tid) => (editTeamNames[tid] || "").trim() || teamNames[tid];
  // One Save per card, lit only when that card holds something unsaved. The
  // comparison is against the documents, not against the last save, so a
  // director who types and then undoes it by hand sees the light go out.
  const teamDirty = (tid) => (
    pendingTeamName(tid) !== teamNames[tid]
    || (brandEdit[tid] || "") !== (savedBrand(tid)?.color || "")
    || (brandLogoEdit[tid] || null) !== (savedBrand(tid)?.logo || null)
  );
  // Both teams share one branding document, so the other half is written back
  // from what is already saved rather than from its edit state — otherwise
  // saving one card would quietly commit the other card's pending edits and
  // put out its Save light.
  const saveTeam = async (tid) => {
    const name = pendingTeamName(tid);
    if (name !== teamNames[tid]) await onSaveTeamNames({ ...teamNames, [tid]: name });
    const other = tid === "A" ? "B" : "A";
    await onSaveBranding({
      [brandKey(tid)]: teamBrandDoc(tid),
      [brandKey(other)]: savedBrand(other),
    });
    notify?.(`${name} saved`);
  };

  // Every place outside this console shows "First LastInitial" (e.g. "Kevin J").
  // We persist that as the player's `name` so all existing display code keeps
  // working unchanged; first_name/last_name are the full source of truth,
  // edited only here. Falls back to first-name-only when no last name is set.
  const toDisplayName = (first, last) => {
    const f = (first || "").trim();
    const l = (last || "").trim();
    return l ? `${f} ${l[0].toUpperCase()}` : f;
  };
  const fullName = (p) =>
    (p.first_name || p.last_name)
      ? [p.first_name, p.last_name].filter(Boolean).join(" ").trim()
      : (p.name || "");
  const [courseSearch, setCourseSearch] = useState("");
  const [courseStateFilter, setCourseStateFilter] = useState("MI");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [refetchingTees, setRefetchingTees] = useState(false);
  const [coursePreview, setCoursePreview] = useState(null);
  // The course library, opened from the round it is about to be assigned to.
  const [coursePicker, setCoursePicker] = useState(false);
  const searchTimerRef = useRef(null);

  const [editRound, setEditRound] = useState(1);
  // A director who shortens the tournament while standing on the round they
  // just removed would otherwise be editing a round with no pill to return
  // to. Falls back to the last one that is left.
  useEffect(() => {
    if (tournamentRounds.length && !tournamentRounds.includes(editRound)) {
      setEditRound(tournamentRounds[tournamentRounds.length - 1]);
    }
  }, [tournamentRounds, editRound]);
  const [roundFormat, setRoundFormat] = useState("");
  const [roundTeeTime, setRoundTeeTime] = useState("");
  // The day this round is played, YYYY-MM-DD. Trip Info derives the whole
  // weekend's dates from these — see lib/tripInfo — so this is the only
  // place a date is typed and there is no trip-level pair to drift from it.
  const [roundDate, setRoundDate] = useState("");
  const [hcpOverrides, setHcpOverrides] = useState({});
  // Per round, and seeded EMPTY. It used to open as
  // `{1:"low_man",2:"low_man",3:"low_man",4:"full"}` — the retired
  // `round === 4 ? "full"` heuristic written out longhand, which was only ever
  // a stand-in for "round 4 is the Team Best Ball round" and stopped being
  // true the moment a director moved that format somewhere else. An absent
  // entry falls through to defaultHandicapMode(format), which asks the format
  // itself; see the hydration effect and formRound below.
  const [handicapMode, setHandicapMode] = useState({}); // per round
  const [chDeltas, setChDeltas] = useState({});
  // ── Who the last GHIN sync moved ────────────────────────────────
  // `{ [player_id]: { from, to, delta } }`, replaced whole on every run of the
  // batch sync (see GhinSyncButton's onDeltas). The toast can only say "3
  // updated", and three of sixteen is a roster to scroll looking for numbers
  // nobody wrote down — so the rows that moved carry the same ▲/▼ badge a tee
  // change raises in the Formats tab.
  //
  // Deliberately NOT stored on the player document. It is a fact about the
  // sync that just ran, and a stored one would outlive its own truth: a
  // director who types an index by hand afterwards would leave a badge
  // claiming a move GHIN made to a number that is no longer there. Losing it
  // on a reload is the right trade — the answer it gives is "what did I just
  // change", and that question is asked while the screen is still open.
  const [ghinDeltas, setGhinDeltas] = useState({});
  const [editingPlayer, setEditingPlayer] = useState(null); // { pid, first, last, nick, hi, ov, dir }
  // ── Who each signed-in account is ───────────────────────────────
  // uid → the name that account holds in whichever edition it claimed one,
  // for the sign-in picker on an unclaimed row. An email is what a
  // membership carries and it does not always identify anybody — Apple's
  // Hide My Email relay address names nobody at all — and this is the screen
  // where picking the wrong man writes his phone onto another man's record.
  //
  // Asked only while such a sheet is open, and keyed on the uids rather than
  // on the arrays: `memberships` and `tPlayers` are live snapshots whose
  // identity changes on every write in the project, so depending on them
  // would re-run the query all weekend for a control nobody has open.
  const [accountNames, setAccountNames] = useState({});
  const sheetPid = editingPlayer?.isNew ? null : (editingPlayer?.pid || null);
  const sheetUnclaimed = !!sheetPid && !isClaimed((tPlayers || []).find(x => x.player_id === sheetPid));
  const membershipUids = (memberships || []).map(m => m.uid || m.id).filter(Boolean).sort().join(",");
  useEffect(() => {
    if (!sheetUnclaimed) return undefined;
    let alive = true;
    loadAccountNames(membershipUids ? membershipUids.split(",") : [])
      .then((names) => { if (alive) setAccountNames(names); });
    return () => { alive = false; };
  }, [sheetUnclaimed, membershipUids]);
  const [teeAssignments, setTeeAssignments] = useState({}); // { round: { pid: teeName } }
  // Which player's row is open for a tee of their own. One at a time: two open
  // rows is two lists of the same swatches on screen with nothing saying which
  // belongs to whom.
  const [teeRowOpen, setTeeRowOpen] = useState(null); // player_id | null
  const [nassau, setNassau] = useState(NASSAU_DEFAULT);
  const [scoringType, setScoringType] = useState(SCORING_TYPE_MATCH);
  // The other scoring axis: how a side's number for a hole is made. "format"
  // on the formats that answer it themselves, otherwise the concrete method
  // the director picked off that format's menu ("best_ball", "team_total").
  const [holeScoring, setHoleScoring] = useState(HOLE_SCORING_FORMAT);
  // Raw saved allowance for the round being edited, or null to mean "the
  // format's default". Kept raw ({pct} / {low,high}) so a director who never
  // touches it stores nothing, and a later change to a format's recommended
  // allowance still reaches the rounds nobody edited.
  const [allowance, setAllowance] = useState(null);
  // Raw saved counting scores for the round being edited ({front, back}), or
  // null to mean "the format's default". Same reasoning as the allowance
  // above: a director who never touches it stores nothing.
  const [counting, setCounting] = useState(null);
  // What one hole is worth on each nine, when the round is settled hole by
  // hole. Null means "the default", same as the two above.
  const [holePoints, setHolePoints] = useState(null);
  // What each result against par pays, on the one format whose table is the
  // director's to set. Null means "the default", same as the three above.
  const [parPoints, setParPoints] = useState(null);
  // Whether the round is sealed (lib/reveal.js). A concrete boolean rather
  // than the null-means-default the four above use: "is this round shown to
  // the field" is not a scoring detail with a recommended value, it is a yes
  // or a no, and the seeding that picks the opening answer happens once in
  // roundSealed rather than on every read.
  const [sealed, setSealed] = useState(false);
  // Whether the whole field plays one tee. A property of the ROUND, stored on
  // its document beside the format and the seal, because it is a decision
  // about the day rather than a preference of whoever is holding the phone —
  // a director who sets it on Saturday's round and hands the phone over has
  // set it for everybody, and it survives a reload.
  //
  // It is a CONSTRAINT, not a shortcut: the field-wide row already assigned
  // everyone in one tap. What this adds is the guarantee — with it on, the
  // per-player tee cannot be reached at all, so a stray thumb on a name row
  // cannot quietly put one man on the golds an hour before the draw.
  const [uniformTee, setUniformTee] = useState(false);
  // ── Handicap-lock state ──
  // Read-only here: locking is automatic on the first score of a round (see
  // ensureRoundLock in App). These flags only gate the round form's editing.
  const lockState = roundLockState(roundLocks, editRound);
  const roundIsLocked = lockState !== LOCK_OPEN;
  const roundIsFinal = lockState === LOCK_FINAL;
  // Whether this round is carrying an amendment its snapshot has not caught
  // up with — see lib/roundAmend. It does not gate the control, it words it:
  // a reopened round is waiting on this and says so, a round that merely
  // locked on its first score is not.
  const wasReopened = amendNeedsRefresh(roundLocks?.[editRound]);
  // A FINAL round never offers it — the round has to be reopened first, which
  // is what makes the amendment a real gate rather than a speed bump. Every
  // other locked round does, because a frozen snapshot with no way to re-take
  // it is the gate-with-no-door this whole flow exists to close: a director
  // who spots a wrong tee on the third hole would otherwise be editing a
  // field the scoring has already stopped reading. What keeps that honest is
  // the confirm below, which prints the handicaps about to move, in numbers,
  // behind a typed RECALCULATE.
  const canRecalc = roundIsLocked && !roundIsFinal;
  const [recalcBusy, setRecalcBusy] = useState(false);

  // Which of this round's frozen indexes the roster has since moved away from
  // — see lockedHiDrift. Computed here rather than in the row so the count at
  // the foot of HANDICAPS and the mark on the rows are the same list: a
  // heading saying three moved with two marks under it is worse than either.
  //
  // `realPlayers` so it counts the same men the rows below draw — 2020's
  // compiled card has no index to drift.
  const hiDrift = useMemo(
    () => lockedHiDrift(roundLocks, editRound, realPlayers(tPlayers)),
    [roundLocks, editRound, tPlayers],
  );
  const hiDriftBy = useMemo(
    () => Object.fromEntries(hiDrift.map((d) => [d.pid, d])),
    [hiDrift],
  );

  // Recalculating re-derives every player's Course Handicap for the round
  // from live values, which CHANGES A FINISHED RESULT. So it says what it is
  // about to do in numbers before it does it, and again in numbers afterwards
  // — the two most common outcomes are "nine handicaps moved" and "nothing
  // moved", and a director who cannot tell those apart has no way to know
  // whether their correction was on the right field.
  //
  // The preview is built by re-taking the snapshot WITHOUT writing it, so the
  // list shown is the list that will land rather than an estimate of it.
  //
  // The flush is load-bearing: the CH boxes auto-save on a 700ms debounce, so
  // a director who types a corrected figure and taps straight away would
  // otherwise preview and freeze the number he was correcting. The maps go
  // over with it rather than being read back out of App, which would wait on
  // a Firestore echo for the same reason.
  const doRecalculate = async () => {
    if (!onRecalculateRound) return;
    await flushRoundSave();
    const inputs = { chOverrides: hcpOverrides, teeAssignments };
    const preview = await onRecalculateRound(editRound, { preview: true, inputs });
    if (!preview) { notify("Could not read this round's handicaps — try again", "error"); return; }
    const { rows, changed, unchanged, settings, settingsChanged } = preview.impact;

    // Nothing on the STROKE side at all — neither a player's handicap nor one
    // of the round's frozen settings. Both halves have to be clear before
    // this is the right thing to say: an allowance correction moves every
    // stroke in the round and not one stored Course Handicap, so reading only
    // the players here told a director their fix was somewhere else when it
    // was sitting right in front of them. See describeRefreshImpact.
    if (!changed && !settingsChanged) {
      confirm({
        title: `Nothing to recalculate`,
        message: `Every handicap in Round ${editRound} already matches the current players, tees, allowance and course. Whatever you corrected was not on the handicap side — scores and point values are live and have already landed.`,
        alert: true,
      });
      return;
    }

    const settingList = settings.map(d => `• ${d.label}: ${describeSettingValue(d.from)} → ${describeSettingValue(d.to)}`);
    const playerList = rows.slice(0, 8).map(r => `• ${r.name}: ${r.from} → ${r.to}`);
    if (rows.length > 8) playerList.push(`• …and ${rows.length - 8} more`);

    // The headline counts whichever is actually moving. A round whose
    // allowance changed but whose stored handicaps did not is a real and
    // common shape, and "Move 0 handicaps?" is not a question anybody can
    // answer.
    const title = changed
      ? `Move ${changed} handicap${changed === 1 ? "" : "s"} in a round that has been played?`
      : `Re-score a round that has been played?`;

    const ok = await confirm({
      eyebrow: `Round ${editRound}`,
      title,
      message: [
        ...(settingsChanged ? ["The round's frozen settings will be re-taken:", ...settingList, ""] : []),
        ...(changed
          ? [`${changed} Course Handicap${changed === 1 ? "" : "s"} will change and ${unchanged} will not:`, ...playerList, ""]
          : ["No stored Course Handicap moves — but the settings above allocate strokes, so the round still re-scores.", ""]),
        "This re-allocates strokes on holes that have already been played, so match results in this round can change. It is the point of the recalculate — just be sure it is what you meant.",
      ].join("\n"),
      confirmLabel: "Recalculate",
      destructive: true,
      requireText: "RECALCULATE",
    });
    if (!ok) return;

    setRecalcBusy(true);
    try {
      const res = await onRecalculateRound(editRound, { inputs });
      notify(
        res
          ? (changed
            ? `Round ${editRound} recalculated — ${changed} handicap${changed === 1 ? "" : "s"} moved`
            : `Round ${editRound} recalculated — ${settingsChanged} setting${settingsChanged === 1 ? "" : "s"} re-taken`)
          : "Could not recalculate — nothing was changed",
        res ? "success" : "error"
      );
    } catch {
      notify("Could not recalculate — nothing was changed", "error");
    } finally { setRecalcBusy(false); }
  };

  // Popup replacement for the old always-visible lock banner: raised when a
  // control in the handicap section is touched on a locked/final round.
  // FINAL blocks the change and warns on every attempt; merely LOCKED lets
  // the change through (it's saved for reference, scoring stays on the
  // snapshot) and warns once per round per visit rather than on every tap.
  const lockWarnedRef = useRef({});
  const warnRoundLocked = () => {
    if (roundIsFinal) {
      // Names the way out rather than stopping at "no". A dead end here is
      // what sent the one director who needed this into the Firebase console
      // — the guard was right that the field should not move, and wrong to
      // imply that nothing could ever move it. See lib/roundAmend.
      confirm({
        title: `Round ${editRound} is final`,
        message: "These fields are read-only while the round is final.\n\nTo correct it, reopen the round first — Finalize Round, at the top of this tab, then Correct a finished round.",
        alert: true,
      });
      return true; // block the change
    }
    if (roundIsLocked && !lockWarnedRef.current[editRound]) {
      lockWarnedRef.current[editRound] = true;
      confirm({
        title: `Round ${editRound} is locked`,
        message: "Its handicaps are frozen on the snapshot taken when it locked. Edit what you need, then tap Recalculate at the foot of HANDICAPS to score the round off the new figures.",
        alert: true,
      });
    }
    return false; // allow the change
  };

  // ── Changing the points on a round that is over ──────────────────────
  // What a match is WORTH stays editable on a final round, deliberately and
  // correctly: point values are read live over the snapshot, so a wrong Nassau
  // allotment can be fixed on a round the field finished yesterday and it
  // lands on the leaderboard immediately (scoring.js reads getRoundHolePoints
  // and its neighbours live, over the lock — see "WHAT IS FROZEN" there).
  //
  // "Immediately" is the part nobody was told. The field freezes the format,
  // greys the handicaps and refuses the taps — and then takes a Nassau edit
  // silently and moves a finished result under sixteen men, with no confirm
  // and the auto-save line four sections below the fold. A director had every
  // reason to read the round as read-only and no way to learn otherwise.
  //
  // So: once per round per visit, on the first points edit — and THE EDIT IS
  // CARRIED THROUGH THE DIALOG rather than discarded by it.
  //
  // That last part is not a detail. Refusing the keystroke that raises the
  // question puts the director back where this file has already been once:
  // they type a 2, something happens, and the box still reads what it read
  // before. It reads as the app eating the input, they type it again, and the
  // lesson learned is that this field is unreliable. So the attempted change
  // is held as a thunk and applied on yes — one tap, nothing retyped.
  //
  // Not a per-keystroke confirm, and not a block: this edit is legitimate and
  // is the entire reason the field stays live on a finished round. Only the
  // first one per round per visit has to be deliberate.
  const pointsWarnedRef = useRef({});
  const warnFinalPoints = (apply) => {
    if (!roundIsFinal || pointsWarnedRef.current[editRound]) return false;
    pointsWarnedRef.current[editRound] = true;
    confirm({
      eyebrow: `Round ${editRound}`,
      title: `Round ${editRound} is final — change the points anyway?`,
      message: [
        "Changing what a match is worth re-scores this round straight away. The leaderboard moves as soon as the change saves, for everybody.",
        "",
        "Handicaps, format and hole scoring stay frozen — only the point values are live.",
      ].join("\n"),
      confirmLabel: "Change the points",
    }).then(ok => {
      // Yes: the change the director already made lands now, unretyped.
      // No: nothing was applied, so there is nothing to undo — and the flag
      // is cleared so the next attempt asks again rather than sliding through.
      if (ok) apply?.();
      else pointsWarnedRef.current[editRound] = false;
    });
    return true;   // this call does not apply; the dialog will
  };

  // The other half of the same rule, for the three controls that decide how a
  // round is SCORED rather than what it is worth: format, form of play and
  // hole scoring. A final round's scoring never moves, so they stand down —
  // and they say so rather than taking the tap and discarding it, which is
  // what the whole form used to do (see savedRound).
  //
  // Not warnRoundLocked: that one lets a merely-LOCKED round through with a
  // note that the change is "saved for reference", which is true of a handicap
  // field and false of these — a format change re-scores a locked round for
  // real. Only FINAL is refused here; LOCKED passes silently, as it always has.
  const finalScoringLocked = () => {
    if (!roundIsFinal) return false;
    confirm({
      title: `Round ${editRound} is final`,
      message: "Its format and scoring are read-only while the round is final. What the matches are worth — the Nassau pots and the point values — can still be changed, and those land straight away.\n\nTo change the format itself, reopen the round first: Finalize Round, at the top of this tab, then Correct a finished round.",
      alert: true,
    });
    return true;
  };

  const showChDelta = (key, delta) => {
    if (!delta) return;
    setChDeltas(prev => ({ ...prev, [key]: delta }));
    setTimeout(() => setChDeltas(prev => { const n = {...prev}; delete n[key]; return n; }), 3500);
  };

  // ══ Formats tab: auto-save ═══════════════════════════════════════════
  // The round form has no Save button — every edit commits on its own.
  // Three rules keep that from becoming a write storm or a data-loss bug:
  //
  //   • Diffed, never fired blindly. `formRound` (what the director sees)
  //     is compared against `storedRound` (what Firestore holds) and a
  //     write happens only when the two disagree. Hydration, switching
  //     rounds and the echo of our own write all land on "equal" and do
  //     nothing — which is also what stops a feedback loop.
  //   • Debounced, and captured. A burst of typing (tee times, nassau
  //     values) collapses into one write, and the payload is snapshotted
  //     when the timer is armed — so leaving the round mid-burst still
  //     writes the round that was edited, not the one now on screen.
  //   • Hydration steps around its own echo, and nothing else. Firestore
  //     values are adopted as they arrive — including the first time,
  //     when an empty form legitimately differs from a document nobody
  //     has read yet — with one exception: a document that is byte-for-
  //     byte what we just sent is not re-applied, so it cannot snap an
  //     input back while the director is still typing into it. Gating
  //     hydration on "is the form dirty" instead would deadlock on that
  //     first load and then write the empty form over real data.
  //
  // A final round is not closed to every edit — only to the three that would
  // re-score it. See savedRound below, and finalScoringLocked above.

  // What Firestore currently holds for `editRound`, with every default
  // resolved the same way the scoring path resolves it (see enrichedRounds).
  const storedRound = useMemo(() => {
    const tr = tRounds.find(t => t.round_number === editRound) || {};
    const fmt = tr.format || DEFAULT_FORMAT;
    // Both scoring axes read through resolveScoring, so a round still stored
    // with the pre-split `scoring_type: "team"` seeds the form as Match +
    // Best Ball, and rewrites itself into the two fields on the next save.
    // Reading `tr.scoring_type` raw here left "team" in the form, where no
    // Form of Play pill matched it and the Best Ball toggle read Off.
    //
    // A round that names no form of play takes its FORMAT's, which is the
    // whole point of having one — a scramble opens on Total, a Team Best Ball
    // on Points. A round that names one keeps it, unless its format cannot
    // score it (Points off Team Best Ball), in which case the format wins.
    const form = tr.scoring_type
      ? resolveFormOfPlay(fmt, resolveScoring(tr).formOfPlay)
      : formDefaultFor(fmt);
    return {
      course_id: tr.course_id || "",
      format: fmt,
      handicap_mode: tr.handicap_mode || defaultHandicapMode(fmt),
      date: tr.date || "",
      tee_time: tr.tee_time || "",
      nassau_front: tr.nassau_front ?? 1,
      nassau_back: tr.nassau_back ?? 1,
      nassau_overall: tr.nassau_overall ?? 1,
      scoring_type: form,
      hole_scoring: roundHoleScoring(fmt, resolveScoring(tr).holeScoring),
      allowance: roundAllowance(fmt, tr.allowance),
      counting_scores: roundCounting(fmt, tr.counting_scores),
      hole_points: roundHolePoints(form, tr.hole_points),
      par_points: roundParPoints(fmt, tr.par_points),
      // Raw, so the auto-save diff compares the form against what Firestore
      // actually holds. `sealed_seed` is what an unwritten round OPENS at and
      // is never part of the signature — see roundSealedSeed.
      sealed: !!tr.sealed,
      sealed_seed: roundSealedSeed(fmt, tr.sealed, roundIsFinal),
      // Off on a round that has never carried it, which is what every round
      // written before the switch existed is: the per-player tee has always
      // been reachable, and turning it off is not a change to make on a
      // director's behalf.
      uniform_tee: !!tr.uniform_tee,
      ch_overrides: hcpOverridesFromDb?.[editRound] || {},
      tee_assignments: teeAssignmentsFromDb?.[editRound] || {},
    };
  }, [tRounds, editRound, hcpOverridesFromDb, teeAssignmentsFromDb, roundIsFinal]);

  // The same shape, built from the form. `course_id` rides along unchanged
  // — it belongs to the Courses tab and is only here so a round write does
  // not drop it.
  const formRound = useMemo(() => {
    // Every derived field is normalized against the format the form is
    // CURRENTLY showing, so picking a new format re-shapes the allowance, the
    // counts, the hole-scoring method and the form of play in the same render
    // that changes it — rather than leaving a stale value to read as an edit.
    const fmt = roundFormat || storedRound.format;
    const form = resolveFormOfPlay(fmt, scoringType);
    return {
      course_id: storedRound.course_id,
      format: fmt,
      handicap_mode: handicapMode[editRound] || defaultHandicapMode(fmt),
      // Straight through, unlike tee_time above: a date has to be CLEARABLE,
      // and `|| storedRound.date` would make an emptied box read as no edit.
      // Safe because the auto-save is gated on `formSeeded`, so the blank
      // this state holds before hydration is never diffed against Firestore.
      date: roundDate,
      tee_time: roundTeeTime || storedRound.tee_time,
      nassau_front: nassau.front,
      nassau_back: nassau.back,
      nassau_overall: nassau.overall,
      scoring_type: form,
      hole_scoring: roundHoleScoring(fmt, holeScoring),
      allowance: roundAllowance(fmt, allowance),
      counting_scores: roundCounting(fmt, counting),
      hole_points: roundHolePoints(form, holePoints),
      par_points: roundParPoints(fmt, parPoints),
      sealed,
      uniform_tee: uniformTee,
      ch_overrides: hcpOverrides[editRound] || {},
      tee_assignments: teeAssignments[editRound] || {},
    };
  }, [storedRound, roundFormat, handicapMode, editRound, roundDate, roundTeeTime, nassau, scoringType, holeScoring, allowance, counting, holePoints, parPoints, sealed, uniformTee, hcpOverrides, teeAssignments]);

  const storedSettingsSig = roundSettingsSignature(storedRound);
  const hcpDocSig = JSON.stringify(hcpOverridesFromDb ?? null);
  const teeDocSig = JSON.stringify(teeAssignmentsFromDb ?? null);

  // ── What a FINAL round still accepts ───────────────────────────────
  // The round lock's guarantee is about STROKES, and it says so: handicaps,
  // tees, mode, allowance, course and hole tables freeze, and "Nassau/point
  // values (a director legitimately adjusts what a match is worth; that never
  // changes strokes)" deliberately do not (lib/roundLocks). scoring.js scores
  // the same way — getRoundHolePoints, getRoundCounting and getRoundParPoints
  // all take the LIVE value over the snapshot so a correction lands.
  //
  // This form drew a second, wider line and drew it INVISIBLY: `roundIsFinal`
  // discarded the whole write while leaving half the controls live. A director
  // retyping a final round's Nassau pots watched the box take the number and
  // the leaderboard never move — the edit was thrown away on its way out, and
  // it came back on the next reload. That is the failure this file's own
  // Tournament card was rewritten to stop making.
  //
  // So one line, in one place, and it is the lock's: a final round's SCORING is
  // frozen — its format and its two scoring axes, the three fields that would
  // re-score a finished round — and what a match is WORTH is not. The three
  // controls are read-only below (see finalScoringLocked); pinning them here as
  // well is what makes that a guarantee rather than a habit, so a control added
  // later cannot quietly re-score 2019.
  const savedRound = useMemo(() => (roundIsFinal ? {
    ...formRound,
    format: storedRound.format,
    scoring_type: storedRound.scoring_type,
    hole_scoring: storedRound.hole_scoring,
  } : formRound), [roundIsFinal, formRound, storedRound]);

  const formSig = roundSignature(savedRound);
  const roundDirty = formSig !== roundSignature(storedRound);

  const saveTimerRef = useRef(null);
  const pendingSaveRef = useRef(null);  // { round, payload, sig } armed but not yet written
  const lastWrittenRef = useRef(null);  // { round, payload, sig } — the write whose echo to ignore

  // ── Hydration ──
  // Each of the three documents records the version it last adopted. That
  // is what makes "has the form caught up with Firestore?" answerable —
  // see `formSeeded` below — and it re-seeds on a round switch, on a fresh
  // document, and on nothing else.
  const [seed, setSeed] = useState(null);                     // { round, sig } — round settings
  const [mapSeed, setMapSeed] = useState({ hcp: null, tee: null });
  const seededRound = seed?.round === editRound;

  useEffect(() => {
    if (seededRound && seed.sig === storedSettingsSig) return;
    // ── Which of the two re-seeds is this? ─────────────────────────
    // A DOCUMENT arriving for the round already on screen, or the form being
    // pointed at a DIFFERENT round. The two guards below belong only to the
    // first, and letting them reach the second is what leaked one round's
    // settings onto another.
    //
    // Both guards say the same thing: "the form already holds these values,
    // leave it alone". That is true of a document echoing back to the round
    // the director is looking at — he may have typed something newer on top
    // of it, and re-seeding would take his keystrokes away. It is NOT true
    // the moment the pills move: the boxes then hold the round he came FROM,
    // and `lastWrittenRef` outlives a round switch, so a round he had edited
    // earlier in the session came back matching its own guard.
    //
    // And the damage was not confined to the screen. `setSeed` above is what
    // marks the round hydrated, which is what arms the auto-save — so the
    // form sat there holding the other round's format, form of play, tee
    // time, date, counting scores and `sealed`, decided it was dirty, and
    // wrote every one of them onto this round. Editing a hole contribution
    // on round 4, glancing at round 1 and coming back turned the Final
    // Countdown off.
    //
    // `seededRound` is exactly the flag that tells them apart, and it is read
    // BEFORE setSeed overwrites it.
    const sameRound = seededRound;
    setSeed({ round: editRound, sig: storedSettingsSig });
    if (sameRound) {
      // ── A FORM WITH UNSAVED EDITS IS NEWER THAN THE DOCUMENT ──────
      // The one rule the other two are special cases of, and the one that
      // was missing. A director types 5, the debounce sends it, and he types
      // 4 before Firestore answers — the echo of 5 then arrives describing a
      // round that is already out of date, and seeding from it put 5 back in
      // the box under his thumb and wrote it out again.
      //
      // `pendingSaveRef` did not cover that: it is cleared the moment the
      // write is FLUSHED, and the echo arrives after. What is still true at
      // that moment is that the form and the document disagree, and when
      // they disagree on the round being edited it is the form that is
      // ahead. So it holds, and the debounce writes it.
      if (roundDirty) return;
      // The two below are now the cheap path rather than the guarantee: both
      // imply the form is dirty, so the rule above already covers them. They
      // stay because an echo lands on every keystroke, and answering it with
      // thirteen setState calls that write back the values already in the
      // boxes is a re-render per character for nothing.
      //
      // A queued write owns the form — re-seeding would discard the very
      // edits it is about to send.
      if (pendingSaveRef.current?.round === editRound) return;
      const written = lastWrittenRef.current;
      if (written && written.round === editRound && roundSettingsSignature(written.payload) === storedSettingsSig) return;
    }
    setRoundFormat(storedRound.format);
    setRoundDate(storedRound.date);
    setRoundTeeTime(storedRound.tee_time);
    setNassau({ front: storedRound.nassau_front, back: storedRound.nassau_back, overall: storedRound.nassau_overall });
    setScoringType(storedRound.scoring_type);
    setHoleScoring(storedRound.hole_scoring);
    setAllowance(storedRound.allowance);
    setCounting(storedRound.counting_scores);
    setHolePoints(storedRound.hole_points);
    setParPoints(storedRound.par_points);
    setSealed(storedRound.sealed_seed);
    setUniformTee(storedRound.uniform_tee);
    setHandicapMode(prev => ({ ...prev, [editRound]: storedRound.handicap_mode }));
  }, [seed, seededRound, editRound, storedSettingsSig, storedRound, roundDirty]);

  // The two per-round maps arrive as whole documents spanning every round,
  // so they are adopted wholesale — the Matches tab reads the other rounds'
  // slices for its CH preview. The slice being edited is held back in two
  // cases: the document is the echo of our own write, or a write for that
  // round is already queued (which happens when the arriving document is
  // the echo of an *earlier* round's write, landing while the director has
  // moved on). Everything else is a value we do not have, so it wins.
  useEffect(() => {
    if (mapSeed.hcp === hcpDocSig) return;
    setMapSeed(s => ({ ...s, hcp: hcpDocSig }));
    if (!hcpOverridesFromDb) return;
    const hold = pendingSaveRef.current?.round === editRound ? editRound
      : echoedSlice(lastWrittenRef.current, editRound, "ch_overrides", hcpOverridesFromDb[editRound]);
    setHcpOverrides(adoptRoundMap(hcpOverridesFromDb, hold));
  }, [hcpDocSig, mapSeed.hcp, hcpOverridesFromDb, editRound]);
  useEffect(() => {
    if (mapSeed.tee === teeDocSig) return;
    setMapSeed(s => ({ ...s, tee: teeDocSig }));
    if (!teeAssignmentsFromDb) return;
    const hold = pendingSaveRef.current?.round === editRound ? editRound
      : echoedSlice(lastWrittenRef.current, editRound, "tee_assignments", teeAssignmentsFromDb[editRound]);
    setTeeAssignments(adoptRoundMap(teeAssignmentsFromDb, hold));
  }, [teeDocSig, mapSeed.tee, teeAssignmentsFromDb, editRound]);

  // True once the form reflects every document currently in hand. Until it
  // is, "form differs from Firestore" means "hydration has not landed yet",
  // not "the director changed something" — and auto-saving on that reading
  // would write the pre-hydration form straight over the real data.
  const formSeeded = seededRound && seed.sig === storedSettingsSig
    && mapSeed.hcp === hcpDocSig && mapSeed.tee === teeDocSig;

  // Which rounds are FINAL, kept in a ref because writeRound is a stable
  // callback and cannot close over a value derived on each render. Keyed by
  // round rather than a bare boolean: a write is debounced, so it can land
  // after the director has switched to another round, and the toast has to
  // speak for the round that was WRITTEN.
  const roundIsFinalRef = useRef({});
  useEffect(() => {
    roundIsFinalRef.current = Object.fromEntries(
      tournamentRounds.map(r => [r, roundLockState(roundLocks, r) === LOCK_FINAL])
    );
  }, [roundLocks, tournamentRounds]);

  const AUTOSAVE_MS = 700;
  // Carries the round it refers to: the status line is per-round, and a
  // director who switches tabs should not be told the round they just
  // opened was saved.
  const [autoSave, setAutoSave] = useState(null); // { phase: "saving"|"saved"|"error", round }

  // The three documents the Save button used to write, in the same order.
  const writeRound = useStableCallback(async ({ round, payload, sig, priced }) => {
    lastWrittenRef.current = { round, payload, sig };
    setAutoSave({ phase: "saving", round });
    try {
      await db.upsert("bc_hcp_overrides", { id: editionDocId(`bc_hcp_r${round}`), tournament_id: TOURNAMENT_ID, round_number: round, ch_overrides: payload.ch_overrides });
      await db.upsert("bc_tee_assignments", { id: editionDocId(`bc_tee_r${round}`), tournament_id: TOURNAMENT_ID, round_number: round, assignments: payload.tee_assignments });
      await onSetRound({
        id: editionDocId(`bc_round_${round}`),
        tournament_id: TOURNAMENT_ID,
        round_number: round,
        course_id: payload.course_id,
        format: payload.format,
        handicap_mode: payload.handicap_mode,
        date: payload.date,
        tee_time: payload.tee_time,
        nassau_front: payload.nassau_front,
        nassau_back: payload.nassau_back,
        nassau_overall: payload.nassau_overall,
        scoring_type: payload.scoring_type,
        hole_scoring: payload.hole_scoring,
        allowance: payload.allowance,
        counting_scores: payload.counting_scores,
        hole_points: payload.hole_points,
        par_points: payload.par_points,
        // `reveal_through` is deliberately absent — the reveal is driven from
        // the scoreboard and must never move because somebody edited a tee
        // time. See onSetReveal in App and lib/reveal.js.
        sealed: payload.sealed,
        uniform_tee: payload.uniform_tee,
      });
      setAutoSave({ phase: "saved", round });
      // ── Say so, on the one round where it matters ──────────────────
      // The auto-save status line is the answer to "did that save?" for every
      // other round, and it is enough for them: it sits under the form and a
      // director editing a live round is looking at the form.
      //
      // A FINAL round is different in two ways at once. The edit that reaches
      // it is usually one of the point values — most of the rest is read-only
      // — and that edit re-scores a result sixteen men have already been told.
      // It also happens at the top of a long form, four sections above a
      // status line nobody scrolls to.
      //
      // So it toasts. `notify` is portaled over everything (see the Toast
      // note in CLAUDE.md), which is the whole reason it can be trusted to
      // arrive where the status line cannot be seen.
      //
      // ── It says which half of the form moved, and nothing more ──────
      // A final round still takes a date and a tee time, and neither moves a
      // point, so the two answers are not the same answer. `priced` is
      // computed against what Firestore holds at the moment the save is
      // armed, so it covers everything the debounce coalesced.
      //
      // Neither line warns, and that is deliberate: the warning belongs
      // BEFORE the edit, where warnFinalPoints already puts it, and a toast
      // arrives after the change has landed. A toast that announced a moved
      // leaderboard was a warning nobody could act on, in a sentence that
      // then had to be spent on a corrected tee time as well.
      if (roundIsFinalRef.current[round]) {
        notify(`Rd ${round} ${priced ? "Format updated" : "saved"}`, "success");
      }
    } catch (err) {
      console.error("Round auto-save failed", err);
      lastWrittenRef.current = null;   // let the next edit retry
      setAutoSave({ phase: "error", round });
      notify(`Round ${round} could not be saved`, "error");
    }
  });

  // Returns the write when there was one, so a caller that needs the edit to
  // be IN Firestore before it does something else can await it. Recalculate
  // is that caller: it freezes a snapshot off these very values.
  const flushRoundSave = useStableCallback(() => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    return pending ? writeRound(pending) : undefined;
  });

  // Arm the debounce. `formRound` only gets a new identity when something
  // it is built from actually changed, so a re-render mid-write does not
  // re-arm the timer and duplicate the write.
  useEffect(() => {
    if (!formSeeded) return;
    if (!roundDirty) { pendingSaveRef.current = null; return; }
    // Re-sending a payload we already wrote can only mean the two sides
    // disagree about something the diff cannot reconcile. Stop, rather
    // than trade writes with Firestore forever.
    const written = lastWrittenRef.current;
    if (written && written.round === editRound && written.sig === formSig) return;
    // Both sides are normalized the same way (see storedRound and formRound),
    // so a round that merely has no stored `hole_points` does not read as a
    // re-price the first time anything else is saved.
    const priced = pricingSignature(savedRound) !== pricingSignature(storedRound);
    pendingSaveRef.current = { round: editRound, payload: savedRound, sig: formSig, priced };
    saveTimerRef.current = setTimeout(flushRoundSave, AUTOSAVE_MS);
    return () => { if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; } };
  }, [formSeeded, roundDirty, savedRound, storedRound, formSig, editRound, flushRoundSave]);

  // Leaving the round (or the console) commits whatever is still queued.
  // Declared after the debounce effect so its cleanup runs second: the
  // timer is cancelled first, then the captured payload is written.
  useEffect(() => () => flushRoundSave(), [editRound, flushRoundSave]);

  // Which round the Matches tab is editing. The builder's own selection state
  // lives in MatchSetup; this stays here so the chosen round survives a trip
  // to another admin tab.
  //
  // RESOLVED rather than stored, and off the scoring gate's own answer
  // (`currentRound` — today's round, else the lowest unfinalized). Seeded at 1
  // it opened on Round 1 every time the console was left, because App unmounts
  // AdminView with the tab: on the Saturday of a four-round week a director
  // reaching for the draw landed on Friday's finished round, which is the same
  // hazard `scoringRoundNumber` exists to keep the SCORING tab off. Holding the
  // tap and falling back also survives the chosen round being deleted while it
  // is on screen — the same shape GroupsView uses for the player's copy.
  const [pickedMatchRound, setPickedMatchRound] = useState(null);
  const matchRound = pickedMatchRound != null && tournamentRounds.includes(pickedMatchRound)
    ? pickedMatchRound
    : (tournamentRounds.includes(currentRound) ? currentRound : (tournamentRounds[0] ?? 1));
  const setMatchRound = setPickedMatchRound;
  const [showEditions, setShowEditions] = useState(false);

  if (!user.isDirector) return (
    <div style={{ textAlign: "center", padding: 40 }}>
      <div style={{ fontSize: FS.jumbo, marginBottom: 12 }}>🔒</div>
      <div style={{ fontSize: FS.lead, fontWeight: 700, color: BC.t1 }}>Directors Only</div>
    </div>
  );

  // ── Course Search (ported from WBC) ──
  // Tee colours (TEE_COLORS / resolveTeeColor / TeeSwatch) are module-level,
  // shared with the tee pickers on the Formats tab.

  // Query the course APIs (RapidAPI + GolfCourseAPI) and return parsed
  // results. No state writes — shared by the debounced search box AND the
  // "re-fetch tees" action in the course editor.
  // ONE query per provider per search, and no pagination. The providers match
  // anywhere in the name — a search for "Dunes" comes back with Kiva Dunes and
  // Wild Dunes, so this is not a first-word search — but a broad word has more
  // matches than one page holds, and the course somebody wanted can be absent
  // from a screen full of results.
  //
  // Paging past that was considered and declined. It would spend a request per
  // page on every debounced keystroke to make one-word searches exhaustive, on
  // a box a director opens a few times a year to add a course. Typing another
  // word is free and immediate. The results list says so when it is long
  // enough for the distinction to matter.
  const fetchCourseResults = async (query, stateFilter) => {
    const q = (query || "").trim();
    if (q.length < 2) return [];
    try {
        const stateParam = stateFilter ? `&state=${encodeURIComponent(stateFilter)}` : "";
        let results = [];
        const decodeHtml = (str) => str ? str.replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'") : str;
        const hasRealSlope = (c) => (c.tee_boxes||[]).some(tb => parseInt(tb.slope) !== 113) || (parseInt(c.slope) !== 113 && !!c.slope);
        const stateMatches = (courseState, filter) => {
          if (!filter || !courseState) return true;
          return courseState.trim().toUpperCase() === filter.trim().toUpperCase();
        };

        const parseRapidAPI = (rawCourses, sf) => rawCourses.filter(c => stateMatches(c.state, sf)).map((c, ci) => {
          const sc = Array.isArray(c.scorecard) ? c.scorecard : [];
          const hole_pars = sc.map(h => parseInt(h.Par) || 4);
          const hole_handicaps = sc.map(h => parseInt(h.Handicap) || 0);
          const par = hole_pars.reduce((a,b) => a+b, 0) || 72;
          const teeKeys = [...new Set(sc.flatMap(h => h.tees ? Object.keys(h.tees) : []))];
          const tees = teeKeys.length ? teeKeys.map((key, ti) => {
            const sample = sc.find(h => h.tees?.[key]);
            const color = sample?.tees?.[key]?.color || key;
            const yardage = sc.reduce((a, h) => a + (parseInt(h.tees?.[key]?.yards) || 0), 0);
            const hole_yards = sc.map(h => parseInt(h.tees?.[key]?.yards) || 0);
            return { name: color || key, color: resolveTeeColor({ name: color||key, color: color||"" }, ti), slope: parseInt(c.slopeRating)||113, rating: parseFloat(c.courseRating)||72.0, par, yardage, hole_yards };
          }) : [{ name:"Default", color: resolveTeeColor({name:"Default",color:""}, 0), slope: parseInt(c.slopeRating)||113, rating: parseFloat(c.courseRating)||72.0, par, yardage:0, hole_yards:[] }];
          return { id:`rapid_${c._id||ci}`, name:decodeHtml(c.name)||"Unknown", city:c.city||"", state:c.state||"", par, slope:parseInt(c.slopeRating)||113, rating:parseFloat(c.courseRating)||72.0, hole_pars, hole_handicaps, tee_boxes:tees, _source:"RapidAPI" };
        });

        const parseGolfCourseAPI = (rawCourses) => {
          const arr = Array.isArray(rawCourses) ? rawCourses : (rawCourses.courses || []);
          return arr.map((c, ci) => {
            const teesObj = c.tees || {};
            const allTees = Array.isArray(teesObj.male) && teesObj.male.length ? teesObj.male : (teesObj.female || []);
            const tees = allTees.map((t, ti) => ({ name:t.tee_name||"Default", color:resolveTeeColor({name:t.tee_name||"",color:""}, ti), rating:parseFloat(t.course_rating)||72.0, slope:parseInt(t.slope_rating)||113, par:parseInt(t.par_total)||72, yardage:parseInt(t.total_yards)||0, hole_yards:(t.holes||[]).map(h=>parseInt(h.yardage)||0) }));
            const firstTee = allTees[0]; const holes = firstTee?.holes || [];
            return { id:`gc_${c.id||ci}`, name:decodeHtml([c.club_name,c.course_name].filter(Boolean).join(" – ")||c.name||"Unknown"), city:c.location?.city||c.city||"", state:c.location?.state||c.state||"", par:parseInt(firstTee?.par_total)||72, slope:parseInt(firstTee?.slope_rating)||113, rating:parseFloat(firstTee?.course_rating)||72.0, hole_pars:holes.map(h=>parseInt(h.par)||4), hole_handicaps:holes.map(h=>parseInt(h.handicap)||0), tee_boxes:tees, _source:"GolfCourseAPI" };
          });
        };

        // 1. RapidAPI
        try {
          const r = await fetch(apiUrl(`/api/courses2?search=${encodeURIComponent(q)}${stateParam}`));
          if (r.ok) { const data = await r.json(); const raw = Array.isArray(data)?data:(data.courses||data.data||[]); results = [...results, ...parseRapidAPI(raw, stateFilter)]; }
        } catch(e) { console.log("[RapidAPI] failed:", e); }

        // 2. GolfCourseAPI
        try {
          const r2 = await fetch(apiUrl(`/api/courses?search=${encodeURIComponent(q)}${stateParam}`));
          if (r2.ok) {
            const data2 = await r2.json();
            const gcParsed = parseGolfCourseAPI(data2);
            const existingNames = new Set(results.map(r => r.name.toLowerCase()));
            for (const gc of gcParsed) {
              if (!stateMatches(gc.state, stateFilter)) continue;
              if (!existingNames.has(gc.name.toLowerCase())) results.push(gc);
            }
          }
        } catch(e) { console.log("[GolfCourseAPI] failed:", e); }

        // If no results with state filter, retry without state param but still filter client-side
        if (results.length === 0 && stateFilter) {
          try {
            const r3 = await fetch(apiUrl(`/api/courses2?search=${encodeURIComponent(q)}`));
            if (r3.ok) { const d3 = await r3.json(); const raw3 = Array.isArray(d3)?d3:(d3.courses||d3.data||[]); results = [...results, ...parseRapidAPI(raw3, stateFilter)]; }
          } catch { /* a fallback search that fails simply adds nothing */ }
          try {
            const r4 = await fetch(apiUrl(`/api/courses?search=${encodeURIComponent(q)}`));
            if (r4.ok) { const d4 = await r4.json(); const gc4 = parseGolfCourseAPI(d4).filter(c => stateMatches(c.state, stateFilter)); for (const gc of gc4) { if (!results.find(r => r.name.toLowerCase() === gc.name.toLowerCase())) results.push(gc); } }
          } catch { /* likewise — the results already gathered still stand */ }
        }

        return results.map(c => ({ ...c, _incompleteData: !hasRealSlope(c) }));
      } catch(err) { console.log("Course fetch failed:", err); return []; }
  };

  // An API result has no scorecard until somebody reviews one, and the editor
  // draws eighteen boxes off these two arrays — an absent one is eighteen
  // holes of nothing to type in.
  const withScorecard = (c) => ({
    ...c,
    hole_pars: c.hole_pars?.length ? c.hole_pars : Array(18).fill(4),
    hole_handicaps: c.hole_handicaps?.length ? c.hole_handicaps : Array(18).fill(0).map((_, i) => i + 1),
  });

  const doCourseSearch = (query, stateOverride) => {
    setCourseSearch(query);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (!query.trim() || query.trim().length < 2) { setSearchResults([]); return; }
    searchTimerRef.current = setTimeout(async () => {
      setSearchLoading(true);
      const stateFilter = stateOverride !== undefined ? stateOverride : courseStateFilter;
      setSearchResults(await fetchCourseResults(query, stateFilter));
      setSearchLoading(false);
    }, 400);
  };

  // Assigning a course rewrites the round document, so every field it already
  // carries has to ride along — a bare course_id write would blank the format
  // and the tee times with it.
  const assignCourseToRound = async (r, courseId) => {
    const tr = tRounds.find(t => t.round_number === r);
    await onSetRound({
      id: editionDocId(`bc_round_${r}`), tournament_id: TOURNAMENT_ID,
      round_number: r, course_id: courseId,
      format: tr?.format || DEFAULT_FORMAT, tee_time: tr?.tee_time || "",
      nassau_front: tr?.nassau_front || 1, nassau_back: tr?.nassau_back || 1,
      nassau_overall: tr?.nassau_overall || 1,
    });
  };

  // The saved library, filtered by the same box that queries the API — so a
  // course you already have surfaces above the search results rather than
  // being added a second time.
  const courseQuery = courseSearch.trim().toLowerCase();
  const libraryCourses = courseQuery.length >= 2
    ? courses.filter(c => (c.name || "").toLowerCase().includes(courseQuery) || (c.city || "").toLowerCase().includes(courseQuery))
    : courses;

  // ── The Tournament tab's fields ──────────────────────────────────
  // Condensed by PADDING and WEIGHT, not by dropping a type rung. The tab was
  // five cards of chunky boxes and took two screens of scrolling to read; it
  // is now about two thirds the height.
  //
  // The 16px is load-bearing and stays: mobile Safari zooms the whole page in
  // when a focused input's font-size is under 16px, and it does not zoom back
  // out — so a smaller box here would trade a scroll for a viewport the
  // director has to pinch their way out of on every field. See the note on
  // the FS scale in theme.js, which says the same thing.
  const TournFieldStyle = { flex: 1, minWidth: 0, boxSizing: "border-box", padding: "6px 10px", background: BC.inp, border: `1px solid ${BC.bdr}`, borderRadius: 7, color: BC.t1, fontSize: FS.lead, fontWeight: 600, outline: "none", fontFamily: FONT };
  const TournLabelStyle = { fontSize: FS.label, fontWeight: 700, color: BC.t3, letterSpacing: 0.5, width: 52, flexShrink: 0, textTransform: "uppercase" };
  const TournCardStyle = { background: BC.card, borderRadius: 12, border: `1px solid ${BC.bdr}`, padding: "10px 12px", marginBottom: 10 };
  const TournHeadStyle = { fontSize: FS.label, fontWeight: 700, color: BC.t3, letterSpacing: 1.5, textTransform: "uppercase" };
  // Every Save on this tab is the shared one from theme.js — gold only while
  // its card holds something the documents do not already say. See saveBtn.
  const TournSaveStyle = (dirty) => saveBtn(dirty, { compact: true });

  const InputStyle = { width: "100%", padding: "10px 12px", background: BC.inp, border: `1px solid ${BC.bdr}`, borderRadius: 8, color: BC.t1, fontSize: FS.body, boxSizing: "border-box", outline: "none", fontFamily: FONT };
  // ── The small numeric boxes on the round form ──────────────────────
  // FS.lead is 16px and that is NOT a style choice. Mobile Safari zooms the
  // page in when a focused input is under 16px and does not zoom back out —
  // so tapping the Nassau box left a director on a viewport they had to pinch
  // out of, with the form's left-hand labels off the side of the screen. The
  // theme says exactly this next to the FS scale; the Formats tab's numeric
  // fields were the ones that never got it, because they are the smallest
  // boxes in the app and 14px looked like the way to fit them.
  //
  // It is not: the rule is condense with PADDING, never by dropping a type
  // rung. These carry one to three characters, so a tighter box at 16px fits
  // what a looser box at 14px did.
  //
  // Defined once so the next numeric field added here inherits it rather than
  // re-deriving 14px from the field beside it, which is how all seven of them
  // came to be wrong together.
  const NumInputStyle = {
    ...InputStyle, marginBottom: 0, fontSize: FS.lead,
    textAlign: "center", padding: "4px 2px",
  };
  const LabelStyle = { fontSize: FS.label, color: BC.t3, fontWeight: 700, letterSpacing: 1, marginBottom: 4, display: "block" };
  const BtnStyle = { padding: "10px 20px", borderRadius: 10, border: "none", fontSize: FS.body, fontWeight: 700, cursor: "pointer", background: `linear-gradient(135deg, ${BC.amber}, ${BC.amberDim})`, color: ON_AMBER };

  return (
    <div style={{ fontFamily: FONT }}>
      <EditionSwitcher open={showEditions} onClose={() => setShowEditions(false)} canManage />
      {/* Tabs — pinned to the top of the scroll area so the bar stays in the
          SAME place on every sub-tab, regardless of that tab's content
          height, and in the same place the other views pin their own lead
          control. See StickyTop for how the seam is painted. */}
      <StickyTop style={{ marginBottom: 4 }}>
      <SegmentedToggle
        /* "Event" rather than "Tournament": five tabs is what this bar holds
           on a phone, and that was the label that made it not fit. "Budget"
           is a rung longer than the "$" that stood here and still shorter
           than "Players", so the bar is no tighter than it already was — a
           sixth tab is what would break it, not this word.

           The key stays `money`. It names what the tab is FOR, which is a
           wider thing than the sub-tab that shares its label, and renaming
           it would churn every reference for a string nobody sees. */
        options={[["players","Players"],["rounds","Formats"],["matches","Matches"],["money","Budget"],["tournament","Event"]]}
        value={tab}
        onChange={setTab}
      />
      </StickyTop>

      {tab === "players" && (
        <div>
          {/* Is the field set up? Signed in, and will they get the tee time.
              Collapsed by default — it is a pre-tournament check, not
              something to read while running a round. See lib/playerActivity
              for why push is read off a token and never off a permission. */}
          <PlayerActivityPanel tPlayers={tPlayers} memberships={memberships} />
          {(tPlayers || []).some(p => p.auth_email) && (
            <button
              onClick={async () => {
                if (!(await confirm("Remove every signed-in email from the roster, in all editions? Names stay linked and Admin still shows who is who from their accounts."))) return;
                const res = await scrubRosterEmails();
                notify(res.ok ? `Cleared ${res.count} email${res.count === 1 ? "" : "s"} from the roster` : res.error, res.ok ? "success" : "error");
              }}
              style={{ margin: "0 0 10px", minHeight: 44, padding: "8px 14px", borderRadius: 8, background: "transparent", border: `1px solid ${BC.danger}`, color: BC.danger, fontSize: FS.small, fontWeight: 700, cursor: "pointer" }}
            >Remove emails from roster</button>
          )}
          {[teams.A, teams.B].map(team => (
            <div key={team.id} style={{ marginBottom: 10 }}>
              {/* Team header, laid out on the PLAYER ROW's columns rather than
                  on its own: same 8px gutters, same 52% name block, same 56px
                  slot after it. That is what lets the GHIN control below sit
                  over the numbers it acts on instead of merely near them. */}
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8, padding: "8px 8px", background: team.color + ALPHA.tint, borderRadius: 10, border: `1px solid ${team.accent}${ALPHA.line}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5, flexBasis: "52%", flexGrow: 0, flexShrink: 1, minWidth: 0 }}>
                {team.logo && !editingTeam && (
                  <img src={team.logo} alt={team.name} style={{ width: 28, height: 28, objectFit: "contain", flexShrink: 0 }} />
                )}
                {editingTeam === team.id ? (
                  <input
                    autoFocus
                    value={editTeamNames[team.id]}
                    onChange={e => setEditTeamNames(n => ({ ...n, [team.id]: e.target.value }))}
                    onBlur={() => setEditingTeam(null)}
                    onKeyDown={async e => {
                      if (e.key === "Enter") {
                        const newName = editTeamNames[team.id].trim();
                        if (!newName) { setEditingTeam(null); return; }
                        if (await confirm(`Rename to "${newName}"?`)) {
                          await onSaveTeamNames({ ...teamNames, [team.id]: newName });
                        }
                        setEditingTeam(null);
                      }
                      if (e.key === "Escape") setEditingTeam(null);
                    }}
                    style={{ flex: 1, background: "transparent", border: "none", borderBottom: `1px solid ${team.accent}`, color: team.accent, fontSize: FS.small, fontWeight: 800, letterSpacing: 1, outline: "none", textTransform: "uppercase" }}
                  />
                ) : (
                  <span
                    onClick={() => setEditingTeam(team.id)}
                    title="Click to edit team name"
                    style={{ fontSize: FS.small, fontWeight: 800, color: team.accent, letterSpacing: 1, flex: 1, minWidth: 0, cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                  >{teamNames[team.id].toUpperCase()}</span>
                )}
                </div>
                {/* The handicap column's head. The batch GHIN re-sync is the
                    only thing that acts on that whole column, so it IS the
                    header — a dedicated row for one icon was a row of mostly
                    nothing. It syncs every linked player in the tournament,
                    not team A's: it is over the column, not inside the team,
                    and the prompt it raises says so before anything is
                    written. Team B's header keeps the empty slot so both
                    headers stay on the same columns as the rows. */}
                <span style={{ display: "inline-flex", alignItems: "center", width: 56, flexShrink: 0 }}>
                  {team.id === "A" && (
                    <GhinSyncButton players={realPlayers(tPlayers)} onUpdatePlayer={onUpdatePlayer} notify={notify} confirm={confirm} onDeltas={setGhinDeltas} compact />
                  )}
                </span>
                <span style={{ flex: 1, minWidth: 8 }} />
                {/* + Add button, over the rows' Edit */}
                <button
                  onClick={() => setEditingPlayer(seedPlayerForm({ isNew: true, team: team.id, first: "", last: "", nick: "", hi: "", ov: "", dir: false, cap: false, wd: false }))}
                  title="Add player"
                  style={{
                    padding: "3px 10px", borderRadius: 8, border: `1px solid ${team.accent}${ALPHA.line}`,
                    background: "transparent", color: team.accent,
                    fontSize: FS.lead, fontWeight: 700, cursor: "pointer", lineHeight: 1, flexShrink: 0,
                  }}>+</button>
              </div>

              {/* Player list. `realPlayers` drops 2020's compiled card — it is a
                  roster row so Team Best Ball has a ball on that side, not a
                  golfer anybody can edit. See lib/players.isBorrowedBall. */}
              {realPlayers(tPlayers).filter(p => p.team === team.id).map(p => {
                const overridden = p.hi_override != null && String(p.hi_override).trim() !== "";
                const effHI = overridden ? p.hi_override : p.handicap_index;
                const synced = !overridden && !!p.ghin_number;
                const moved = ghinDeltas[p.player_id];
                return (
                  <div key={p.player_id} style={{ background: BC.card, borderRadius: 6, padding: "4px 8px", border: `1px solid ${BC.bdr}`, display: "flex", flexDirection: "row", alignItems: "center", gap: 6, boxShadow: `inset 3px 0 0 ${team.accent}${ALPHA.line}`, marginBottom: 2 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, flexBasis: "52%", flexGrow: 0, flexShrink: 1, minWidth: 0 }}>
                      <span style={{ fontSize: FS.small, fontWeight: 600, color: playerNameColor(), minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{fullName(p)}</span>
                      {/* Drawn from the membership document, which is the
                          flag the security rules check. Not from the
                          roster, which cannot be checked by them and would
                          be free to disagree. */}
                      {playerIsDirector(memberships, p) && <span title="Tournament director" style={{ fontSize: FS.small, flexShrink: 0, lineHeight: 1 }}>👑</span>}
                      {captainOf(p) === p.team && <span title="Side captain — narrates the Final Countdown" style={{ fontSize: FS.small, flexShrink: 0, lineHeight: 1 }}>📣</span>}
                      {/* Whether this name has been claimed by a sign-in.
                          The director is the only person who can answer
                          "why can't I pick my own name" (somebody else
                          claimed it, or they claimed it on a different
                          account), so the answer lives where they are. */}
                      {isClaimed(p) && <span title={`Signed in as ${accountLabel(p, membershipFor(memberships, p))}`} style={{ fontSize: FS.label, flexShrink: 0, lineHeight: 1, opacity: 0.75 }}>🔗</span>}
                    </div>
                    {/* Index column doubles as the sync-status glyph: amber * =
                        override, blue G = synced from GHIN, plain = manual. */}
                    <span title={overridden ? `Director override — GHIN/base index is ${fmtHI(p.handicap_index)}` : (synced ? "Synced from GHIN" : "Manual index")}
                      style={{ display: "inline-flex", alignItems: "center", gap: 4, width: 56, flexShrink: 0 }}>
                      {/* Through `fmtHI`, like every other index in the app: a
                          plus handicap is STORED negative (see lib/ghin), and
                          this column printed the stored value raw — so the one
                          man in the field playing off a plus read "-2.1" here
                          and "+2.1" on every screen a golfer sees. It matters
                          more now the badge beside it names the pair he moved
                          between. */}
                      <span style={{ fontSize: FS.small, fontWeight: overridden ? 700 : 500, color: overridden ? BC.amberInk : playerNameColor() }}>
                        {fmtHI(effHI)}{overridden ? "*" : ""}
                      </span>
                      {synced && <span style={{ fontSize: FS.micro, fontWeight: 800, letterSpacing: 0.2, color: BC.hcpBlue, border: `1px solid ${BC.hcpBlue}${ALPHA.line}`, background: BC.hcpBlue + ALPHA.tint, borderRadius: 3, padding: "1px 3px", lineHeight: 1 }}>G</span>}
                    </span>
                    {/* What the last GHIN sync did to this man's index. Outside
                        the 56px index column on purpose: it appears and
                        disappears with a sync, and inside the column it would
                        push the number off the header the whole card is
                        aligned to. An override row still gets one — the base
                        index moved even though the strokes did not, and that
                        is exactly when a director wants to revisit the
                        override. The tooltip is where that is said, because
                        the badge is the same badge either way. */}
                    {moved && (
                      <span
                        title={`GHIN sync: index ${fmtHI(moved.from)} → ${fmtHI(moved.to)}${overridden ? " — override still wins" : ""}`}
                        style={{ display: "inline-flex", alignItems: "center", flexShrink: 0, opacity: overridden ? 0.6 : 1 }}>
                        <ChDeltaBadge delta={moved.delta} />
                      </span>
                    )}
                    <span style={{ flex: 1, minWidth: 8 }} />
                    <button onClick={() => setEditingPlayer(seedPlayerForm({ pid: p.player_id, team: p.team, first: p.first_name || (p.last_name ? "" : (p.name || "")), last: p.last_name || "", nick: p.name || "", hi: String(p.handicap_index), ov: (p.hi_override != null && String(p.hi_override).trim() !== "") ? String(p.hi_override) : "", dir: playerIsDirector(memberships, p), cap: captainOf(p) === p.team, wd: p.withdrawn === true, ghin_number: p.ghin_number || null, ghin_name: p.ghin_name || null, ghin_rev_date: p.ghin_rev_date || null, ghin_synced_at: p.ghin_synced_at || null }))} style={{
                      fontSize: FS.label, padding: "2px 8px", borderRadius: 4, border: `1px solid ${BC.bdr}`, background: "transparent", color: BC.t3, cursor: "pointer", flexShrink: 0,
                    }}>Edit</button>
                  </div>
                );
              })}
              {realPlayers(tPlayers).filter(p => p.team === team.id).length === 0 && (
                <div style={{ color: BC.t3, fontSize: FS.small, padding: "6px 10px" }}>No players yet.</div>
              )}
            </div>
          ))}

          {/* Player edit — pop-out modal (portaled so the swipeable row's
              transform can't trap it). One place edits name, nickname, the
              handicap (index merged with the GHIN link), override and role. */}
          {editingPlayer && (() => {
            const isNew = !!editingPlayer.isNew;
            const p = isNew ? null : tPlayers.find(x => x.player_id === editingPlayer.pid);
            if (!isNew && !p) return null;
            // Follows the form, not the saved document, so switching team in
            // the editor recolours the sheet as you tap rather than after Save.
            const acc = (teams[editingPlayer.team] || teams[p?.team] || teams.A).accent;
            const defaultNick = toDisplayName(editingPlayer.first, editingPlayer.last);
            // Against the signature the sheet opened with, so a GHIN sync
            // counts as an edit (it writes into the form, not the database)
            // and re-typing the same handicap does not.
            const playerDirty = playerFormSig(editingPlayer) !== editingPlayer.orig;
            const linked = !!editingPlayer.ghin_number;
            // Who this row's crown can be changed by, and why not.
            // Mirrors the rules exactly (firestore.rules, bc_accounts
            // update) so the button is never offered for a write that
            // would come back refused.
            // The accounts this row could be joined to — every membership not
            // already holding a name in THIS edition. It is what makes the two
            // badges below reachable at all for a man who signed in on a
            // different year: both of them find his membership through the
            // roster row's `auth_uid` (membershipFor), and until something
            // writes it there is nothing to find.
            const linkChoices = isNew ? [] : linkableAccounts(memberships, tPlayers);
            // The one the director has picked but not yet saved, which counts
            // as the membership from here down. Naming a man and naming him
            // captain is ONE act — "this is TJ, and TJ captains Irons" — and
            // the two writes land in the same Save either way. Making it two
            // Saves means opening the sheet twice to do one thing, with the
            // roles greyed out in between under a line that is no longer true.
            const pendingLink = (!isNew && p && !isClaimed(p) && editingPlayer.linkUid)
              ? (linkChoices.find(m => (m.uid || m.id) === editingPlayer.linkUid) || null)
              : null;
            const theirMembership = (isNew ? null : membershipFor(memberships, p)) || pendingLink;
            // The document id and the `uid` field hold the same value for a
            // membership the app minted; one typed into the console by hand —
            // which is how the FIRST director is made — may carry only the id.
            const theirUid = theirMembership ? (theirMembership.uid || theirMembership.id) : null;
            const isSelf = !!theirUid && theirUid === user?.auth_uid;
            const canGrantDirector = !isNew && !isDemoAdmin && !!theirMembership && !isSelf;
            // The armband. Unlike the crown a director MAY set their own — both
            // captains here will be directors, and captaining your own side is
            // not a promotion: it moves one counter on one round. It still needs
            // a membership document, because that is where the flag lives and
            // what the rules read (lib/captains).
            const canGrantCaptain = !isNew && !!theirMembership;
            const capSide = isNew ? null : (editingPlayer.team || p?.team);
            const heldBy = capSide ? captainForSide(memberships, tPlayers, editionId, capSide, membershipFor) : null;
            const captainHint = isNew
              ? "Add them first, then they sign in and claim this name."
              : accountsUnreadable(memberships)
                ? "Can't read the accounts list, so no captain can be named. Re-publish firestore.rules, then reopen this."
                : !theirMembership
                  // The old wording was wrong for the case that actually
                  // happens. A man who signed in on the year being played HAS
                  // signed in; his name here is simply a different row, and
                  // "sign in first" sends a director looking for a problem
                  // that is not there. Point at the control instead.
                  ? (linkChoices.length
                    ? "Nobody is signed in to this name here — set Signed in as below."
                    : "They need to sign in and claim this name first.")
                  : null;
            // Four different reasons the toggle can be unavailable, and
            // they want four different actions from the director. Telling
            // them apart matters most for the last one: an empty accounts
            // list looks exactly like "nobody has signed in", and the fix
            // is nothing to do with the player on screen.
            const directorHint = isNew
              ? "Add them first, then they sign in and claim this name."
              // Administering a demo on a membership alone. The crown lives on
              // a bc_accounts document, which is not scoped to any edition, so
              // granting it here would be a project-wide power handed out by
              // an invented tournament. The rules refuse it; this says so
              // instead of offering a toggle that would come back denied.
              : isDemoAdmin
                ? "This is the demo tournament, so there are no directors to appoint — the crown is real access to the real cup and is granted by a director there."
              : accountsUnreadable(memberships)
                ? "Can't read the accounts list, so no crown can be changed. The rules deployed to Firebase are probably older than this app — re-publish firestore.rules, then reopen this."
                : !theirMembership
                  ? (isClaimed(p)
                      ? "They've claimed this name but haven't entered the invite code on this build yet — ask them to open the app once."
                      // Worded exactly as the captain's is, because it is the
                      // same missing membership and the two hints are
                      // de-duplicated on the way to the screen. Two spellings
                      // of one condition print as two separate problems.
                      : linkChoices.length
                        ? "Nobody is signed in to this name here — set Signed in as below."
                        : "They need to sign in and claim this name first.")
                  : isSelf
                    ? "You can't change your own — that's what stops the last director locking everyone out. Ask the other director, or edit it in the Firebase console."
                    // The toggle is available and says Director. Every other
                    // branch above explains why it ISN'T; this one was just
                    // describing what the word means.
                    : null;
            const close = () => setEditingPlayer(null);
            const set = (patch) => setEditingPlayer(prev => prev ? { ...prev, ...patch } : prev);
            const lbl = { fontSize: FS.micro, fontWeight: 800, letterSpacing: 0.5, color: BC.t3, textTransform: "uppercase", marginBottom: 3, display: "block" };
            // Input font stays at FS.lead (16px) on purpose — anything
            // smaller makes iOS Safari zoom the page on focus. Height is
            // condensed via padding, not by dropping a rung.
            const inp = { fontSize: FS.lead, fontWeight: 600, color: BC.t1, width: "100%", boxSizing: "border-box", background: BC.inp, border: `1px solid ${acc}${ALPHA.line}`, borderRadius: 8, padding: "7px 10px", outline: "none", fontFamily: FONT };
            // ── One role badge ────────────────────────────────────
            // Three states, and the third is the one that has to be
            // distinguishable at a glance: LIT (he has it), GREY (he does
            // not, tap to give it), and FAINT + not tappable (it is not yours
            // to give — the line under the row says why).
            //
            // Grey is `grayscale`, not just a lower opacity. A colour emoji
            // dimmed to half is still gold and still reads as ON from arm's
            // length; drained of colour it reads as an outline of the thing,
            // which is what "not yet" should look like.
            //
            // WHICH IS ALSO WHY THE CAPTAIN IS A MEGAPHONE AND NOT A MICROPHONE.
            // 🎙 is very nearly black — on this theme it was invisible dimmed,
            // and no amount of brightness fixes a glyph that is already dark
            // (multiplying twenty by two is still dark). 📣 is orange, so it
            // greys to something you can see, and it is the better picture of
            // the job anyway: the man is announcing his side to a room.
            //
            // The glyph carries no text, so the name of the role lives in
            // `aria-label` and in the tooltip — and in the confirm on Save,
            // which is where a tap actually costs anything.
            const roleBadge = ({ glyph, label, on, can, hint, accent, onTap }) => (
              <button type="button" key={label}
                disabled={!can}
                title={hint || label}
                aria-label={label}
                aria-pressed={on}
                onClick={onTap}
                style={{
                  width: 36, height: 36, flexShrink: 0, padding: 0,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: FS.body, lineHeight: 1, fontFamily: FONT,
                  borderRadius: 8,
                  border: `1px solid ${on ? accent : BC.bdr}`,
                  background: on ? accent + ALPHA.wash : "transparent",
                  opacity: !can ? 0.28 : on ? 1 : 0.5,
                  filter: on ? "none" : "grayscale(1)",
                  cursor: can ? "pointer" : "default",
                  transition: "opacity 180ms ease, filter 180ms ease, border-color 180ms ease",
                }}>{glyph}</button>
            );
            // GHIN link/sync/unlink writes ONLY into the form here (never the db
            // directly) — the whole modal commits on Save, so add & edit behave
            // identically and Cancel truly discards. `formPlayer` gives
            // GhinLinkButton the shape it expects, built from live form state.
            const formPlayer = {
              player_id: editingPlayer.pid || "new",
              name: (editingPlayer.nick || "").trim() || defaultNick,
              first_name: editingPlayer.first, last_name: editingPlayer.last,
              handicap_index: parseFloat(editingPlayer.hi) || 0,
              ghin_number: editingPlayer.ghin_number || null,
              ghin_name: editingPlayer.ghin_name || null,
              ghin_rev_date: editingPlayer.ghin_rev_date || null,
              ghin_synced_at: editingPlayer.ghin_synced_at || null,
            };
            const ghinWrap = async (updated) => {
              set({
                ...(Object.prototype.hasOwnProperty.call(updated, "handicap_index") ? { hi: String(updated.handicap_index ?? "") } : {}),
                ghin_number: updated.ghin_number ?? null,
                ghin_name: updated.ghin_name ?? null,
                ghin_rev_date: updated.ghin_rev_date ?? null,
                ghin_synced_at: updated.ghin_synced_at ?? null,
              });
            };
            const doSave = async () => {
              const first = (editingPlayer.first || "").trim(), last = (editingPlayer.last || "").trim();
              if (!first) { notify("Enter a first name", "error"); return; }
              const newName = (editingPlayer.nick || "").trim() || toDisplayName(first, last);
              const ovRaw = String(editingPlayer.ov ?? "").trim();
              const newOv = ovRaw === "" ? null : (parseFloat(ovRaw) || 0);
              const newDir = !!editingPlayer.dir;
              const ghinFields = {
                ghin_number: editingPlayer.ghin_number || null,
                ghin_name: editingPlayer.ghin_name || null,
                ghin_rev_date: editingPlayer.ghin_rev_date || null,
                ghin_synced_at: editingPlayer.ghin_synced_at || null,
              };
              if (isNew) {
                const pid = `bc_player_${Date.now()}`;
                await onAddPlayer({ id: pid, player_id: pid, tournament_id: TOURNAMENT_ID, team: editingPlayer.team,
                  name: newName, first_name: first, last_name: last,
                  handicap_index: parseFloat(editingPlayer.hi) || 0, hi_override: newOv, ...ghinFields });
                notify(`Added ${newName}`, "success");
                close();
                return;
              }
              const changes = [];
              const newTeam = editingPlayer.team || p.team;
              const teamChanged = newTeam !== p.team;
              if (teamChanged) changes.push(`Team: ${teamNames[p.team]} → ${teamNames[newTeam]}`);
              if (first !== (p.first_name||"") || last !== (p.last_name||"") || newName !== p.name)
                changes.push(`Name → ${fullName({ first_name: first, last_name: last })} (shows as "${newName}")`);
              const baseChanged = parseFloat(editingPlayer.hi) !== parseFloat(p.handicap_index);
              if (baseChanged) changes.push(`Index: ${p.handicap_index} → ${editingPlayer.hi}`);
              const oldOv = (p.hi_override != null && String(p.hi_override).trim() !== "") ? (parseFloat(p.hi_override) || 0) : null;
              if (newOv !== oldOv) changes.push(`Override: ${oldOv == null ? "—" : oldOv} → ${newOv == null ? "— (use index)" : newOv}`);
              const wasDir = playerIsDirector(memberships, p);
              const dirChanged = canGrantDirector && newDir !== wasDir;
              if (dirChanged) changes.push(`Director: ${wasDir ? "Yes" : "No"} → ${newDir ? "Yes" : "No"}`);
              const wasCap = captainOf(p) === p.team;
              const newCap = canGrantCaptain && editingPlayer.cap === true;
              const capChanged = canGrantCaptain && newCap !== wasCap;
              if (capChanged) changes.push(newCap
                ? `Captain of ${teamNames[capSide] || capSide}`
                : `No longer ${teamNames[capSide] || capSide} captain`);
              if ((editingPlayer.ghin_number || null) !== (p.ghin_number || null))
                changes.push(editingPlayer.ghin_number ? `GHIN: linked #${editingPlayer.ghin_number}` : "GHIN: unlinked");
              const cutSignIn = !!editingPlayer.unlink && isClaimed(p);
              if (cutSignIn) changes.push(`Sign-in: unlink ${accountLabel(p, membershipFor(memberships, p))} — they'll pick their name again next time they open the app`);
              // The other direction. `pendingLink` is already only ever a row
              // nobody holds — the picker is not drawn on a claimed one, and
              // that re-check is what keeps a stale form from writing over a
              // claim that landed while this sheet was open.
              const joinTo = pendingLink;
              if (joinTo) changes.push(`Sign-in: link ${membershipLabel(joinTo, accountNames)}`);
              if (changes.length === 0) { close(); return; }
              const oldEff = oldOv != null ? oldOv : (parseFloat(p.handicap_index) || 0);
              const newEff = newOv != null ? newOv : (parseFloat(editingPlayer.hi) || 0);
              let impact = oldEff !== newEff ? "\n\n" + describeHiChangeImpact(roundLocks, [1,2,3,4]).text : "";
              // The half of a team move this console cannot do for you. A match
              // holds its players in teamA/teamB arrays of its own, so a player
              // already drawn stays on the side they were drawn into no matter
              // what their roster row says — and nothing on screen would tell
              // the director that until the scoring looked wrong.
              if (teamChanged) {
                const drawn = [...new Set((matches || [])
                  .filter(m => matchPlayers(m).includes(p.player_id))
                  .map(m => m.round))].sort((a, b) => a - b);
                impact += drawn.length
                  ? `\n\nRound ${drawn.join(", ")} already has them drawn into a match on their old side. Moving them here does not redraw it — sort that out on the Matches tab.`
                  : "\n\nNo match has been drawn for them yet, so there is nothing else to change.";
              }
              // What CHANGES, not what the role is. Granting it used to
              // recite the nine things Admin contains — a definition of the
              // tab, appended to a list of edits about one player.
              if (dirChanged) impact += newDir
                ? "\n\nThey get the Admin tab and everything in it."
                : "\n\nThey lose the Admin tab. Everything a player does — scores, skins, signatures — is untouched.";
              // Naming a captain stands the old one down, and it is not a
              // detail to discover afterwards — the man losing it is in the
              // room, and it is his half of the evening.
              if (capChanged && newCap) impact += heldBy && heldBy.player_id !== p.player_id
                ? `\n\nThey narrate their side of the Final Countdown from their own phone. ${heldBy.name} stops being captain.`
                : "\n\nThey narrate their side of the Final Countdown from their own phone.";
              if (capChanged && !newCap) impact += "\n\nTheir side will have no captain until you name one — only a director can turn its holes over.";
              // What linking actually buys, because none of it is on this
              // screen: it is this tournament only, and it is somebody's
              // phone that becomes this man on it.
              if (joinTo) impact += `\n\nThis links them for ${tournamentName || "this tournament"} only — every other year is separate. That phone stops being a spectator here and is ${newName} in it.`;
              if (await confirm({ title: "Confirm changes", message: changes.join("\n") + impact })) {
                onUpdatePlayer({ ...p, team: newTeam, name: newName, first_name: first, last_name: last, handicap_index: parseFloat(editingPlayer.hi) || 0, hi_override: newOv, withdrawn: editingPlayer.wd === true, ...ghinFields, ...(cutSignIn ? unlinkPatch() : {}), ...(joinTo ? linkPatch(joinTo) : {}) });
                // A separate document, and one the rules police, so it is
                // reported separately: the roster edit above can succeed
                // while this is refused.
                if (dirChanged) {
                  const res = await onSetDirector(theirUid, newDir);
                  if (!res.ok) notify(res.error, "error");
                  else notify(newDir ? `${newName} is a director` : `${newName} is no longer a director`, "success");
                }
                // Same shape, same reason: another document, policed by its own
                // rule, so it reports separately from the roster edit above.
                // Standing the old captain down is App's job — it is a second
                // membership and this sheet is about one player.
                if (capChanged) {
                  const res = await onSetCaptain(theirUid, newCap ? capSide : null);
                  if (!res.ok) notify(res.error, "error");
                  else notify(newCap ? `${newName} captains ${teamNames[capSide] || capSide}` : `${newName} is no longer captain`, "success");
                }
              }
              close();
            };
            return (
              <Popup onClose={close} portal viewportFit align="start" maxWidth={420} padding={0} outerPadding={12}
                innerStyle={{ background: BC.card, borderRadius: 16, display: "flex", flexDirection: "column", fontFamily: FONT }}>
                <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 10, padding: "13px 16px", borderBottom: `1px solid ${BC.bdr}` }}>
                  <div style={{ flex: 1, fontSize: FS.body, fontWeight: 800, color: BC.t1 }}>{isNew ? "Add Player" : "Edit Player"}</div>
                  <button onClick={close} aria-label="Close" style={{ width: 32, height: 32, borderRadius: 9, border: `1px solid ${BC.bdr}`, background: "transparent", color: BC.t2, fontSize: FS.lead, cursor: "pointer", lineHeight: 1 }}>✕</button>
                </div>
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: 14, display: "flex", flexDirection: "column", gap: 11 }}>
                  <div style={{ display: "flex", gap: 8 }}>
                    <label style={{ flex: 1, minWidth: 0 }}><span style={lbl}>First name</span>
                      <input autoFocus value={editingPlayer.first} onChange={e => set({ first: e.target.value })} style={inp} /></label>
                    <label style={{ flex: 1, minWidth: 0 }}><span style={lbl}>Last name</span>
                      <input value={editingPlayer.last} onChange={e => set({ last: e.target.value })} style={inp} /></label>
                  </div>
                  {/* ── Team ──
                      The one thing about a player this console could not
                      change. Moving somebody between sides meant deleting them
                      from one and adding them to the other — which mints a new
                      player_id, so it cut their sign-in and stranded every
                      score already keyed to the old id.

                      Here it is one tap and the id never moves, so scores,
                      signatures and their sign-in all come with them.

                      Not drag-and-drop: the roster rows already own the swipe
                      gesture, and a long-press-drag between two lists on a
                      phone is the fiddliest way to answer an A-or-B question. */}
                  <div>
                    <span style={lbl}>Team</span>
                    <div style={{ display: "flex", gap: 8 }}>
                      {[teams.A, teams.B].map(t => {
                        const on = editingPlayer.team === t.id;
                        return (
                          <button key={t.id} type="button" onClick={() => set({ team: t.id })}
                            style={{
                              flex: 1, minWidth: 0, fontSize: FS.body, fontWeight: 700,
                              padding: "7px 10px", borderRadius: 8, cursor: "pointer",
                              boxSizing: "border-box", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                              border: `1px solid ${on ? t.accent : BC.bdr}`,
                              background: on ? t.accent + ALPHA.wash : "transparent",
                              color: on ? t.accent : BC.t2,
                            }}>
                            {teamNames[t.id]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {/* ── The two roles, as badges ──────────────────────
                      They were two full-width buttons — "👑 Director" / "Player"
                      on its own half-row, and "📣 Mash Brothers captain" /
                      "Not a captain" on a whole row of its own beneath. Four
                      lines of the sheet, counting their labels, to hold two
                      booleans that are OFF for fourteen of the sixteen men.

                      The badge is the same glyph the roster list already draws
                      beside a name, so there is nothing new to learn: LIT means
                      he has it, GREY means he does not, and a third state —
                      barely there at all — means it is not yours to give,
                      which is what the line underneath explains.

                      TAPPING ONE COMMITS NOTHING. Like every other field here
                      it only moves the form; Save is where the confirm names
                      what is about to change and what it costs, and that is
                      the guard that matters now the target is a 36px square
                      rather than a labelled button. See the Save handler.

                      What the crown IS: `is_director` on their membership
                      document, the only flag the security rules honour. Two
                      things it cannot do, both enforced by those rules rather
                      than here — appoint somebody who has never signed in
                      (there is no document to flag), and change your own (so
                      the last director can never remove themselves).

                      What the armband is: one man per side, and the only thing
                      it grants is the Final Countdown — his side's holes come
                      out when HE taps, off his own phone, after he has told
                      the room what is on them. Naming a new one stands the old
                      one down in the same Save. The side is his TEAM, so there
                      is nothing to pick: moving him across the sheet moves the
                      armband with him, which is why it reads the form's team
                      and not the saved one. */}
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <label style={{ flex: 1, minWidth: 0 }}><span style={lbl}>Nickname</span>
                      <input value={editingPlayer.nick} placeholder={defaultNick} onChange={e => set({ nick: e.target.value })} style={inp} /></label>
                    {!isNew && (
                      <div style={{ flexShrink: 0 }}>
                        <span style={lbl}>Roles</span>
                        <div style={{ display: "flex", gap: 6 }}>
                          {roleBadge({
                            glyph: "👑", label: "Director", on: editingPlayer.dir,
                            can: canGrantDirector, hint: directorHint, accent: BC.amber,
                            onTap: () => set({ dir: !editingPlayer.dir }),
                          })}
                          {roleBadge({
                            glyph: "📣", label: `${teamNames[capSide] || capSide} captain`,
                            on: editingPlayer.cap,
                            can: canGrantCaptain, hint: captainHint, accent: acc,
                            onTap: () => set({ cap: !editingPlayer.cap }),
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  {/* One line per REASON, not one per badge: when a man has
                      never signed in both badges are out for the same reason,
                      and printing it twice reads as two separate problems. */}
                  {!isNew && [...new Set([
                    canGrantDirector ? null : directorHint,
                    canGrantCaptain ? null : captainHint,
                  ].filter(Boolean))].map((h) => (
                    <div key={h} style={{ fontSize: FS.label, color: BC.t3, marginTop: -6, lineHeight: 1.4 }}>{h}</div>
                  ))}
                  {/* ── Withdrawn ──
                      A man who walks in after nine leaves holes that will
                      never be filled, and until this existed his three
                      partners were left with a card that could never be
                      signed and a "can't sign yet" strip that was permanently
                      right and permanently useless.

                      It changes NOTHING about scoring. His holes still count,
                      the leaderboard still reads them, and the match still
                      scores off whoever has scores — this only stops the app
                      waiting on the holes he is never going to post. See
                      lib/cardSigs. */}
                  {!isNew && (
                    <div>
                      <span style={lbl}>Withdrawn</span>
                      <button type="button"
                        onClick={() => set({ wd: !editingPlayer.wd })}
                        style={{ fontSize: FS.body, fontWeight: 700, padding: "7px 10px", borderRadius: 8, cursor: "pointer", width: "100%", boxSizing: "border-box",
                          border: `1px solid ${editingPlayer.wd ? BC.danger : BC.bdr}`, background: editingPlayer.wd ? BC.danger + ALPHA.wash : "transparent", color: editingPlayer.wd ? BC.danger : BC.t2 }}>
                        {editingPlayer.wd ? "Withdrawn — not expected to finish" : "Playing"}
                      </button>
                      {editingPlayer.wd && (
                        <div style={{ fontSize: FS.label, color: BC.t3, marginTop: 5, lineHeight: 1.4 }}>
                          His scores still count. Cards in his match can be signed without the rest of his holes.
                        </div>
                      )}
                    </div>
                  )}
                  {/* The sign-in bound to this name. The link is normally
                      made by the player signing in and tapping his own name;
                      unlinking is the fix for the two things that go wrong —
                      somebody claimed the wrong name, or somebody changed
                      phones and lost the account they used. Like the GHIN
                      link above, it only writes into the form; Save commits
                      it. */}
                  {!isNew && isClaimed(p) && (
                    <div>
                      <span style={lbl}>Signed in as</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", borderRadius: 8, background: BC.inp, border: `1px solid ${editingPlayer.unlink ? BC.danger : BC.bdr}${ALPHA.line}` }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: FS.small, fontWeight: 600, color: editingPlayer.unlink ? BC.t3 : BC.t2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: editingPlayer.unlink ? "line-through" : "none" }}>
                          {accountLabel(p, membershipFor(memberships, p))}
                        </span>
                        <button type="button" onClick={() => set({ unlink: !editingPlayer.unlink })}
                          style={{ flexShrink: 0, fontSize: FS.label, fontWeight: 700, padding: "4px 9px", borderRadius: 6, cursor: "pointer",
                            border: `1px solid ${editingPlayer.unlink ? BC.amber : BC.danger}${ALPHA.line}`, background: "transparent", color: editingPlayer.unlink ? BC.amberInk : BC.danger }}>
                          {editingPlayer.unlink ? "Keep" : "Unlink"}
                        </button>
                      </div>
                    </div>
                  )}
                  {/* ── And the way IN, which did not exist ──
                      A claim writes the uid onto one roster row, in the
                      edition the man was standing in. Cloning carries it
                      forward and nothing carries it back, so somebody who
                      first signed in on the year being played is a stranger
                      in every earlier one — a spectator on a tournament whose
                      roster has his name on it, and unreachable by the
                      captain badge, which finds his membership through this
                      field. See linkPatch in lib/accounts for why the claim
                      cannot work this out for itself. */}
                  {!isNew && !isClaimed(p) && linkChoices.length > 0 && (
                    <div>
                      <span style={lbl}>Signed in as</span>
                      <select
                        value={editingPlayer.linkUid || ""}
                        onChange={(e) => set({ linkUid: e.target.value })}
                        style={{ ...inp, cursor: "pointer" }}
                      >
                        <option value="">Not signed in</option>
                        {linkChoices.map((m) => (
                          <option key={m.uid || m.id} value={m.uid || m.id}>{membershipLabel(m, accountNames)}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {/* Index, the GHIN link, and Override on one row — all
                      handicap-related. GHIN fills/syncs the Index; Override
                      (amber) wins over both when set. */}
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={lbl}>Index</span>
                      <input type="number" inputMode="decimal" value={editingPlayer.hi} placeholder="—" onChange={e => set({ hi: e.target.value })} style={inp} />
                    </div>
                    <div style={{ flexShrink: 0 }}>
                      <span style={lbl}>GHIN</span>
                      <div style={{ height: 35, display: "flex", alignItems: "center", padding: "0 9px", borderRadius: 8, border: `1px solid ${(linked ? BC.green : BC.hcpBlue)}${ALPHA.line}`, background: (linked ? BC.green : BC.hcpBlue) + "12" }}>
                        <GhinLinkButton player={formPlayer} user={user} notify={notify} onUpdatePlayer={ghinWrap} />
                      </div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ ...lbl, color: BC.amberInk }}>Override</span>
                      <input type="number" inputMode="decimal" value={editingPlayer.ov} placeholder={String(p ? p.handicap_index : (editingPlayer.hi || ""))} onChange={e => set({ ov: e.target.value })}
                        style={{ ...inp, border: `1px solid ${BC.amber}${ALPHA.line}`, color: BC.amberInk }} />
                    </div>
                  </div>
                </div>
                <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderTop: `1px solid ${BC.bdr}` }}>
                  {!isNew && (
                    <button onClick={async () => {
                      // Same cascade as deleting a match, from the other end.
                      // The player document goes; their matches and their
                      // posted holes do not. A match keeps the name it was
                      // built with, but the roster row that carried the
                      // handicap is gone — so in any round not yet locked
                      // they'd be re-derived at scratch.
                      const inMatches = matches.filter(m => [...(m.teamA || []), ...(m.teamB || [])].includes(p.player_id));
                      const scored = [1, 2, 3, 4]
                        .map(r => ({ r, holes: holesEntered(holeData, p.player_id, r) }))
                        .filter(x => x.holes > 0);
                      const msg = ["This deletes the player from this edition."];
                      if (inMatches.length) {
                        msg.push("", `Still drawn into ${inMatches.length} match${inMatches.length === 1 ? "" : "es"} (${inMatches.map(m => `M${m.matchNumber ?? "?"}`).join(", ")}). Those matches keep the name but lose the handicap behind it — any round not yet locked would re-derive them at scratch. Delete or re-draw the matches too.`);
                      }
                      if (scored.length) {
                        msg.push("", `${scored.reduce((n, s) => n + s.holes, 0)} scored hole${scored.reduce((n, s) => n + s.holes, 0) === 1 ? "" : "s"} stay in the database (${scored.map(s => `Rd ${s.r}: ${s.holes}`).join(", ")}).`);
                      }
                      if (await confirm({ title: `Remove ${fullName(p)}?`, message: msg.join("\n"), confirmLabel: "Delete", destructive: true })) { onRemovePlayer(p.player_id); close(); } }}
                      title="Delete player" style={{ flexShrink: 0, padding: "9px 11px", borderRadius: 10, background: "transparent", border: `1px solid ${BC.danger}${ALPHA.line}`, color: BC.danger, fontSize: FS.body, fontWeight: 700, cursor: "pointer", lineHeight: 1 }}>🗑</button>
                  )}
                  <span style={{ flex: 1 }} />
                  <button onClick={close} style={{ padding: "10px 16px", borderRadius: 10, background: BC.inp, border: `1px solid ${BC.bdr}`, color: BC.t2, fontSize: FS.body, fontWeight: 700, cursor: "pointer" }}>Cancel</button>
                  {/* Lit only once the sheet holds something its record does
                      not — a director who opened a player to read a handicap
                      and closed it again never had anything to commit. It
                      stays clickable either way: the validation inside doSave
                      is what a first-name-less Add has to hear about. */}
                  <button onClick={doSave} style={{ padding: "10px 20px", borderRadius: 10, border: `1px solid ${playerDirty ? "transparent" : BC.bdr}`, background: playerDirty ? acc : BC.inp, color: playerDirty ? ON_AMBER : BC.t3, fontSize: FS.body, fontWeight: 800, cursor: "pointer", fontFamily: FONT }}>{isNew ? "Add" : "Save"}</button>
                </div>
              </Popup>
            );
          })()}
        </div>
      )}

      {tab === "rounds" && (
        <div>
          {/* ── Finalize ──
              The director's always-available route to the Finalize sheet, and
              the ONLY one that does not wait for the round to be ready: a
              withdrawal or a conceded match leaves holes that will never be
              filled, so the notification in the app shell — which fires on a
              complete round — would never fire for it. It is also the way
              back, since the sheet reopens ANY final round (lib/roundAmend).

              It sits above the round pills rather than inside the form below
              them because it acts on the round the FIELD is playing, not on
              the round this form happens to be editing. Those are different
              questions and putting the button inside the form would conflate
              them.

              This used to be a row in the More menu. It moved here because
              More is a place a player goes, and this is the one act on the
              live tournament that only a director can perform. */}
          {onOpenFinalize && (
            <button onClick={onOpenFinalize} style={{
              width: "100%", marginBottom: 12, padding: "11px 14px", borderRadius: 10,
              display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
              background: finalizeReady ? BC.amberGlow : BC.card,
              border: `1px solid ${BC.amber}${finalizeReady ? ALPHA.line : ALPHA.hair}`,
              color: finalizeReady ? BC.amberInk : BC.t1,
              fontSize: FS.body, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
              textAlign: "left",
            }}>
              <span style={{ minWidth: 0 }}>
                {finalizeRound != null ? `Finalize Round ${finalizeRound}` : "Correct a finished round"}
                <span style={{ display: "block", fontSize: FS.label, fontWeight: 500, color: BC.t3, marginTop: 2 }}>
                  {/* "Freeze it early" is an invitation to do the one thing
                      the closing round refuses (see lib/reveal.revealPending),
                      so the sealed round gets its own line. The row still
                      opens the sheet — correcting a finished round lives
                      behind it too. */}
                  {finalizeRound == null
                    ? "Every round is final — scoring is closed"
                    : revealPending(tRounds.find(t => t.round_number === finalizeRound))
                      ? "Sealed — after the Final Countdown"
                      : finalizeReady
                        ? "Every card is in and attested"
                        : "Freeze it early, or reopen a finished one"}
                </span>
              </span>
              <span style={{ color: finalizeReady ? BC.amberInk : BC.t3, fontSize: FS.lead, flexShrink: 0 }}>›</span>
            </button>
          )}
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {/* Switching round is all these do. The hydration effect re-seeds
                the form from Firestore — including for a round with no
                document yet, which the old inline loader skipped, leaving
                the previous round's settings on screen. */}
            <SegmentedToggle
              variant="pills"
              options={tournamentRounds.map(r => [r, `Rd ${r}`])}
              value={editRound}
              onChange={setEditRound}
              style={{ flex: 1 }}
            />
          </div>
          <div style={{ background: BC.card, borderRadius: 12, padding: "12px 12px", border: `1px solid ${BC.bdr}` }}>
            {/* No heading on the first section. The round pills sit directly
                above this card and already say which round it is — "THE ROUND"
                under them named the thing you had just selected. The sections
                further down still carry headings, because those separate one
                group of settings from the next. */}
            {/* Format + Course — 2 col compact, matched sizing */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
              <div>
                <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, marginBottom: 6 }}>FORMAT</div>
                <select value={roundFormat} disabled={roundIsFinal} onChange={e => {
                  // Picking a format re-seeds every decision that follows from
                  // it. Nothing survives the change that the new format would
                  // not have chosen for itself — a Scramble's 35/15 means
                  // nothing on a Singles round, Points means nothing off Team
                  // Best Ball, and a 2-Man Agg's counts mean nothing anywhere.
                  if (finalScoringLocked()) return;
                  const id = e.target.value;
                  const fmt = FORMATS.find(f => f.id === id);
                  setRoundFormat(id);
                  if (fmt?.nassau) setNassau(fmt.nassau);
                  setScoringType(formDefaultFor(id));
                  // The first option is the format's own rule; on a format with
                  // no menu this resolves to "format" and the section states it.
                  setHoleScoring(resolveHoleMethod(id, null) || HOLE_SCORING_FORMAT);
                  setHandicapMode(prev => ({ ...prev, [editRound]: handicapModeFor(id) }));
                  // Off unless the format is one that is not worth playing
                  // without its allowance — see FORMATS.allowanceOn. Either way
                  // it is the NEW format's answer, never the old one's.
                  setAllowance(allowanceStartsOn(id) ? { enabled: true, ...allowanceDefaultFor(id) } : null);
                  setCounting(null);
                  setHolePoints(null);
                  setParPoints(null);
                  // ── And the seal, which was the one this list forgot ──
                  // Every other field here is re-derived from the NEW format;
                  // `sealed` was carried over from the old one. So a round set
                  // up as a fourball and then changed to Team Best Ball kept
                  // the fourball's Off — the switch read Off on the closing
                  // round, and the write stored it.
                  //
                  // Nothing leaked: `resolveSealed` forces the seal on while a
                  // seal-default round is live, so the board held. But the
                  // switch said one thing and the board did another, on the
                  // one control where a director's whole confidence in the
                  // evening is what he read off it.
                  //
                  // Through the shared rule rather than `sealDefaultFor`
                  // alone, so the format's default and the final-round guard
                  // stay in the one place that owns them (lib/reveal).
                  setSealed(roundSealedSeed(id, null, roundIsFinal));
                }} style={{
                  // FS.lead for the same reason as the numeric boxes above:
                  // iOS zooms a focused <select> under 16px exactly as it does
                  // an input, and does not zoom back out. Height is unchanged —
                  // the padding gives it back.
                  ...InputStyle, marginBottom: 0, fontSize: FS.lead, padding: "6px 8px", height: 38,
                  opacity: roundIsFinal ? 0.5 : 1, cursor: roundIsFinal ? "not-allowed" : "pointer",
                }}>
                  <option value="">Select...</option>
                  {FORMATS.map(f => <option key={f.id} value={f.id} title={f.desc}>{f.label}</option>)}
                </select>
              </div>
              <div>
                <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, marginBottom: 6 }}>COURSE</div>
                {/* Was a dead read-only box saying "Set in Courses tab". Picking
                    a course is a ROUND decision, so it is made here now, in the
                    round it acts on — the library opens over this field instead
                    of living in a tab of its own. */}
                {(() => {
                  const tr = tRounds.find(t => t.round_number === editRound);
                  const course = courses.find(c => c.id === tr?.course_id);
                  return (
                    <button onClick={() => setCoursePicker(true)} style={{
                      width: "100%", padding: "8px 8px", background: BC.inp, borderRadius: 8,
                      border: `1px solid ${course ? BC.bdr : BC.amber + ALPHA.line}`,
                      fontSize: FS.small, color: course ? BC.t1 : BC.amberInk, height: 38,
                      display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4,
                      overflow: "hidden", cursor: "pointer", textAlign: "left", fontFamily: FONT,
                    }}>
                      <span style={{ fontWeight: course ? 400 : 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {course ? course.name : "Choose..."}
                      </span>
                      <span style={{ color: BC.t3, flexShrink: 0 }}>›</span>
                    </button>
                  );
                })()}
              </div>
            </div>

            {/* The format's own sentence (FORMATS.desc) used to print here, in
                full, on every round. It is still on each <option>'s title for
                anyone who wants it — but a director choosing "Four-Ball" knows
                what a four-ball is, and a paragraph restating it sat between
                the format and the tee times on every visit. */}

            {/* Date — WHICH DAY OF THE TRIP this round is played.
                It PULLS FROM Admin → Event rather than opening the whole
                calendar: the trip's first and last day are set there and are
                the source of truth, so this offers the days between them and a
                round cannot be dated outside the trip it belongs to. Set the
                trip's dates and this becomes a four-tap decision instead of a
                date picker per round.

                It falls back to a plain date box when the tournament has no
                dates yet — an empty dropdown would be a dead end, and an
                edition set up before that field existed still has to be
                editable. Clearing is a real edit either way; an undated round
                reads as undated. */}
            {(() => {
              const days = tripDayOptions({ start_date: startDate, end_date: endDate });
              return (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>DATE</div>
                  {days.length ? (
                    <select
                      value={days.includes(roundDate) ? roundDate : ""}
                      onChange={e => setRoundDate(e.target.value)}
                      style={{ ...InputStyle, marginBottom: 0, fontSize: FS.lead, padding: "6px 8px", flex: 1, minWidth: 0 }}
                    >
                      <option value="">Not set</option>
                      {days.map(d => (
                        <option key={d} value={d}>{formatISODate(d, { weekday: true })}</option>
                      ))}
                      {/* A round dated outside the trip — the trip moved after
                          the schedule was built. Kept as an option so it shows
                          what is actually stored instead of silently reading
                          as "Not set". */}
                      {roundDate && !days.includes(roundDate) && (
                        <option value={roundDate}>{formatISODate(roundDate, { weekday: true, withYear: true })} — outside the trip</option>
                      )}
                    </select>
                  ) : (
                    <input
                      type="date"
                      value={roundDate || ""}
                      onChange={e => setRoundDate(e.target.value)}
                      style={{ ...InputStyle, marginBottom: 0, fontSize: FS.lead, padding: "6px 8px", flex: 1, minWidth: 0 }}
                    />
                  )}
                </div>
              );
            })()}

            {/* Tee Times */}

            {(() => {
              // Time parsing/formatting is shared with the Matches tab (see
              // lib/groups.js) so the two editors of this one field can never
              // disagree about what "830" means.
              const teeTimes = roundTeeTime ? roundTeeTime.split("|") : ["","","",""];
              // These boxes ARE the round's groups — G1 is who goes off first,
              // and the Matches tab fills them rather than inventing groups of
              // its own (see lib/groups.js).
              //
              // teeSlotCount, not a local max, because it is the one answer to
              // "how many tee times has this round got" and the Matches tab
              // draws its cards from it. Computed here it drifted: this box
              // counted only the times STORED, so a round whose draw had spread
              // onto a fifth tee time showed four boxes and a fifth card, and
              // the fifth time could not be typed at all.
              const stored = groupsFromDb?.[editRound] || [];
              const slots = teeSlotCount({ tr: { tee_time: roundTeeTime }, groups: stored });
              // The spread to keep when the FIRST tee moves, measured from the
              // later slots. It cannot be measured from times[1] - times[0]:
              // the box writes through on every keystroke, so by the time this
              // runs times[0] is already the new value and that subtraction
              // measures the edit itself. (It did — typing 7:00 over an 8:30
              // first tee against an 8:45 second read as a 105-minute spread
              // and laid the field out to 12:15.)
              const laterSpread = (times) => {
                for (let i = 1; i + 1 < times.length; i++) {
                  const a = parseTeeTime(times[i]), b = parseTeeTime(times[i + 1]);
                  if (a != null && b != null && b > a) return b - a;
                }
                return DEFAULT_TEE_INTERVAL;
              };
              const commitTime = (idx, val) => {
                const times = [...teeTimes];
                while (times.length < slots) times.push("");
                const iv = laterSpread(times);
                const mins = parseTeeTime(val);
                times[idx] = mins != null ? formatTeeTime(mins) : val;
                // Editing the first tee moves the whole sheet; editing the
                // second sets the spread and re-lays everything after it.
                const t0 = parseTeeTime(times[0]);
                if (idx === 0 && t0 != null) {
                  for (let i = 1; i < slots; i++) times[i] = formatTeeTime(t0 + iv * i);
                } else if (idx === 1 && t0 != null) {
                  const t1 = parseTeeTime(times[1]);
                  if (t1 != null && t1 > t0) {
                    for (let i = 2; i < slots; i++) times[i] = formatTeeTime(t0 + (t1 - t0) * i);
                  }
                }
                setRoundTeeTime(times.join("|"));
              };
              const tt = roundTeeTime ? roundTeeTime.split("|") : ["", "", "", ""];
              // ── A fifth tee time, and a sixth ──
              // The sheet was capped at four with nothing to say so: `slots`
              // could only ever grow from times already STORED, and the only
              // writer wrote exactly `slots` of them, so the string could never
              // get longer. Four is the Bourbon Cup's field and will be for a
              // while — but a round that needs five had no way to say it, and
              // the Matches tab's own note about an eighteen-player field
              // described a sheet nobody could actually build.
              //
              // The new slot opens with the time the spread implies, so adding
              // one is one tap rather than one tap and a number.
              const addSlot = () => {
                const times = [...tt];
                while (times.length < slots) times.push("");
                const t0 = parseTeeTime(times[0]);
                times.push(t0 == null ? "" : formatTeeTime(t0 + laterSpread(times) * times.length));
                setRoundTeeTime(times.join("|"));
              };
              // Only ever the LAST one, and never one somebody is standing on:
              // a slot's identity is its POSITION, so removing a middle one
              // would shift every later group onto the wrong time. An occupied
              // last slot says so rather than being dropped and coming
              // straight back — teeSlotCount floors the count at the groups
              // that exist, which is what stops a removed tee time taking four
              // men off the sheet with it.
              const canRemoveSlot = slots > TEE_SLOTS;
              const removeSlot = () => {
                if (!canRemoveSlot) return;
                if ((stored[slots - 1] || []).length) {
                  notify(`The last tee time has players on it — move them first`, "error");
                  return;
                }
                setRoundTeeTime(tt.slice(0, slots - 1).join("|"));
              };
              const stepBtn = {
                ...InputStyle, marginBottom: 0, flexShrink: 0, width: 26, padding: "2px 0",
                fontSize: FS.lead, fontWeight: 800, textAlign: "center", cursor: "pointer",
                background: "transparent", color: BC.gold, fontFamily: FONT, lineHeight: 1.1,
              };
              return (
                // Wraps, so a fifth box drops under the first rather than
                // squeezing four already-scaled inputs down to nothing. At the
                // four this event actually plays it is the row it always was.
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                  <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>TEE TIMES</div>
                  {Array.from({ length: slots }, (_, i) => (
                    <div key={i} style={{ flex: "1 1 54px", maxWidth: 88, display: "flex", alignItems: "center", gap: 3, minWidth: 0 }}>
                      <span style={{ fontSize: FS.label, color: BC.t3, flexShrink: 0, fontWeight: 600 }}>G{i + 1}</span>
                      <input
                        value={stripAMPM(tt[i] || "")}
                        onChange={e => { const times = [...tt]; times[i] = e.target.value; setRoundTeeTime(times.join("|")); }}
                        onBlur={e => commitTime(i, e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") { e.target.blur(); } }}
                        placeholder=""
                        inputMode="numeric"
                        style={{ ...InputStyle, marginBottom: 0, fontSize: FS.lead, padding: "4px 3px", textAlign: "center", minWidth: 0, transform: "scale(0.85)", transformOrigin: "center" }}
                      />
                    </div>
                  ))}
                  {canRemoveSlot && (
                    <button type="button" onClick={removeSlot} aria-label="Remove the last tee time" style={stepBtn}>−</button>
                  )}
                  <button type="button" onClick={addSlot} aria-label="Add a tee time" style={stepBtn}>+</button>
                </div>
              );
            })()}

            {/* ══ HOLE SCORING ══════════════════════════════════════════
                The first of the two scoring axes: how a side's single number
                for a hole is arrived at. Almost every FORMAT answers it
                outright — a 2-Man Best Ball takes the better ball, a 2-Man Agg
                adds both — so the section asks only where something is
                genuinely open, and is absent everywhere else. Three shapes,
                chosen by constants.holeRuleFor:

                  • COUNTING (Team Best Ball) → the count grid below. Best ball
                    is a given; the open question is how many balls count.
                  • CHOICE (the Shamble, and only it) → the two methods as
                    pills. Its name stops at the drive, so whose ball counts
                    coming in is still open.
                  • FIXED → nothing at all; the format's name is the answer.

                The override used to be offered on every format but Team Best
                Ball, which is how a Double Dot round came to be asked whether
                it was a Best Ball round — a question its own name answers, and
                whose "yes" silently discards the Hi/Lo dots and re-scores the
                round in net strokes. 2-Man Agg was the last format still
                asking it: an aggregate is the sum of the side's two nets the
                way a Best Ball is the better of them, so the menu let a
                director score a 2-Man Agg round as a Best Ball by answering a
                question he had already answered by picking the format. Same
                class of bug as offering it on a format that already sums the
                best N (which discarded the counts). */}
            {/* Only when something sits under it — a format that fixes its own
                hole rule (Best Ball, Singles) otherwise left a bare heading. */}
            {(holeRuleFor(formRound.format) !== HOLE_RULE_FIXED
              || holeScoring === HOLE_SCORING_BEST_BALL
              || formatCountsScores(formRound.format)
              || formatUsesParPoints(formRound.format)) && (
              <RoundSectionHeading>
                HOLE SCORING
              </RoundSectionHeading>
            )}
            {(() => {
              const fmtId = formRound.format;
              // Team Best Ball answers this section with its counting grid
              // below, so the override would be both redundant and dangerous.
              if (holeRuleFor(fmtId) === HOLE_RULE_COUNTING) return null;
              const fmt = FORMATS.find(f => f.id === fmtId);
              const options = holeOptionsFor(fmtId);
              const fixed = holeRuleFor(fmtId) === HOLE_RULE_FIXED;
              // The legacy override: a pre-split `scoring_type: "team"` document
              // resolves to best-ball holes, and it can land on a format that
              // has no menu to show it in.
              const stray = fixed && holeScoring === HOLE_SCORING_BEST_BALL;
              const lbl = <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>HOLE SCORE</div>;
              // A fixed format decides this itself, so there is nothing here to
              // set. It used to print the rule anyway, under a label, with no
              // control beside it — a row that could not be acted on. A section
              // holding no decision is not on the page at all now.
              //
              // The exception is a round that arrived already overridden:
              // hiding the control there would leave a setting that is actively
              // scoring the round with no way to see or clear it, so it stays,
              // in amber, with a way back.
              if (fixed && !stray) return null;
              // Pills name the METHODS on offer, not Off/On against a control
              // labelled with a format's name — "Best Ball: Off" read as a
              // claim about what the round IS, rather than as a choice between
              // two ways to score a hole.
              const pills = stray
                ? [{ id: fmtId, label: fmt?.label || "Format", value: HOLE_SCORING_FORMAT },
                   { id: HOLE_SCORING_BEST_BALL, label: "Best Ball", value: HOLE_SCORING_BEST_BALL }]
                : options.map(m => ({ id: m, label: HOLE_METHOD_LABELS[m] || m, value: m }));
              const current = stray ? HOLE_SCORING_BEST_BALL : resolveHoleMethod(fmtId, holeScoring);
              // Same selected-segment object the tab bars use, at the inline
              // size — see theme.segThumb. These rows are the same control as the
              // tab bar above them and used to be drawn three separate ways.
              const bbPill = (active) => ({
                padding: "4px 12px 6px", fontSize: FS.label, fontWeight: 700,
                cursor: roundIsFinal ? "not-allowed" : "pointer",
                ...segThumb(active, { compact: true }),
              });
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {lbl}
                    <div style={segTrack({ compact: true })}>
                      {pills.map(p => (
                        <button key={p.id} onClick={() => { if (finalScoringLocked()) return; setHoleScoring(p.value); }}
                          title={HOLE_METHOD_DESCRIPTIONS[p.value] || describeHoleScore(fmtId, p.value)}
                          style={bbPill(current === p.value)}>{p.label}{current === p.value && <SegRule compact />}</button>
                      ))}
                    </div>
                  </div>
                  {/* The pills name the methods, so the sentence restating the
                      selected one is gone. What stays is the override warning:
                      that is not a description of a control, it is the round
                      not scoring the way its format's name says. */}
                  {stray && (
                    <div style={{ fontSize: FS.label, color: BC.amberInk, lineHeight: 1.5, marginTop: 5 }}>
                      Overriding {fmt?.label || "the format"} — holes score as each side's best net ball.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ── Counting scores ─────────────────────────────────────────
                Team Best Ball only, and the setting that actually defines it.
                The whole side plays one match and a hole is the SUM of that
                side's best N nets.

                N is PER HOLE. The count has moved around for years — the front
                has run 5 and 6, the back 6 and 7 — and the old sheets ramped it
                up inside each nine rather than holding one figure across it. So
                the nine box is the shortcut (type once, set all nine) and the
                18-hole grid underneath is the truth.

                No off switch, unlike the allowance: a Team Best Ball round is
                always counting some number, so the only question is which.
                Shown only when the format asks for it (constants.FORMATS
                carries the `counting` prefill), so every other round's form is
                exactly as it was. */}
            {(() => {
              const fmtId = formRound.format;
              if (!formatCountsScores(fmtId)) return null;
              const prefill = countingDefaultFor(fmtId);
              const cur = resolveCounting(fmtId, counting);   // 18 numbers, always
              // How many a side actually fields, for the "of N" hint and the
              // over-count warning. Read off the round's matches when they
              // exist — that is the roster that will be scored — and off the
              // smaller team otherwise, so the hint is right during setup too.
              const rndMatches = matches.filter(m => m.round === editRound);
              const sideSize = rndMatches.length
                ? Math.max(...rndMatches.flatMap(m => [m.teamA?.length || 0, m.teamB?.length || 0]))
                : Math.min(
                    realPlayers(tPlayers).filter(p => p.team === "A").length,
                    realPlayers(tPlayers).filter(p => p.team === "B").length,
                  );
              const writeHoles = (holes) => setCounting({ holes });
              const setHole = (h, v) => {
                const n = parseInt(v, 10);
                const next = [...cur];
                next[h] = Number.isFinite(n) && n >= 1 ? n : prefill[h < 9 ? "front" : "back"];
                writeHoles(next);
              };
              // The nine box sets all nine of its holes at once. It shows the
              // shared count when the nine is flat and blanks (placeholder
              // "mixed") when it ramps, so it never claims a single figure the
              // holes below disagree with.
              const setNine = (back, v) => {
                const n = parseInt(v, 10);
                if (!Number.isFinite(n) || n < 1) return;
                const next = [...cur];
                for (let h = back ? 9 : 0; h < (back ? 18 : 9); h++) next[h] = n;
                writeHoles(next);
              };
              const nineBox = (back, lbl, hint) => {
                const flat = countingNine(cur, back);
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <span title={hint} style={{ fontSize: FS.label, color: BC.t3, flexShrink: 0, fontWeight: 600 }}>{lbl}</span>
                    <input
                      type="number" step="1" min="1" max="20"
                      value={flat == null ? "" : String(flat)}
                      placeholder="—"
                      onChange={e => setNine(back, e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                      style={{ ...NumInputStyle, width: 44 }} />
                  </div>
                );
              };
              // Two rows of nine, on the same geometry as the hole strips
              // everywhere else in the app, so hole 1 is where hole 1 always is.
              const holeRow = (back) => (
                <div style={{ display: "flex", gap: 2, marginTop: 4 }}>
                  {Array.from({ length: 9 }, (_, i) => {
                    const h = back ? i + 9 : i;
                    const capped = sideSize > 0 && cur[h] > sideSize;
                    return (
                      <div key={h} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                        <span style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 700 }}>{h + 1}</span>
                        <input
                          type="number" step="1" min="1" max="20"
                          value={String(cur[h])}
                          onChange={e => setHole(h, e.target.value)}
                          onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                          style={{
                            ...NumInputStyle, padding: "3px 0",
                            width: "100%", minWidth: 0,
                            color: capped ? BC.amberInk : undefined,
                            border: `1px solid ${capped ? BC.amber + ALPHA.line : BC.bdr}`,
                          }} />
                      </div>
                    );
                  })}
                </div>
              );
              // A count bigger than the side fields is scored at the side size
              // (see scoring.js) rather than stalling the hole — say so here,
              // because the numbers on screen would otherwise be a lie.
              const over = sideSize > 0 && cur.some(n => n > sideSize);
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>COUNTING</div>
                    {nineBox(false, "F9", "Set every front-nine hole at once")}
                    {nineBox(true, "B9", "Set every back-nine hole at once")}
                    {sideSize > 0 && (
                      <span style={{ fontSize: FS.label, color: BC.t3, fontWeight: 600 }}>of {sideSize} a side</span>
                    )}
                  </div>
                  {holeRow(false)}
                  {holeRow(true)}
                  {/* Only the over-count case says anything now. What the grid
                      DOES ("the sum of the side's best N nets") is what a grid
                      of per-hole counts under a heading reading COUNTING
                      already shows; what it can't show is that some of those
                      numbers are higher than there are players to honour them. */}
                  {over && (
                    <div style={{ fontSize: FS.label, color: BC.amberInk, lineHeight: 1.5, marginTop: 5 }}>
                      Only {sideSize} play{sideSize === 1 ? "s" : ""} a side — anything above {sideSize} scores as {sideSize}.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ── Points against par ──────────────────────────────────────
                The two formats that score a hole by what it was against PAR
                rather than against the other side. Both sit under HOLE SCORING
                because that is the decision they make: the table IS how a
                hole's number is arrived at.

                Both tables are the director's to set, and they are different
                games — different RUNGS as well as different values, which is
                why the row is built from the format's own ladder rather than
                one shared list. Stableford prices a hole four under and a
                triple bogey; Tilt's harsher ladder stops at albatross and
                double, and the bottom rung of each carries the "+" that says
                it swallows everything below it. What Tilt's table cannot
                express — the multiplier that rides on a birdie streak — is
                stated underneath, because those rules are the game rather than
                a setting. */}
            {(() => {
              const fmtId = formRound.format;
              if (!formatUsesParPoints(fmtId)) return null;
              // Raw-backed like the allowance: clearing a box leaves it empty
              // rather than snapping back mid-keystroke, and an empty box
              // resolves to the format's default when the round is saved.
              const raw = parPoints || {};
              const prefill = parPointsDefaultFor(fmtId);
              const val = (k) => (raw[k] === undefined || raw[k] === null ? String(prefill[k]) : String(raw[k]));
              const setRung = (k, v) => setParPoints(prev => ({ ...(prev || {}), [k]: v }));
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>POINTS</div>
                    {parResultsFor(fmtId).map(k => (
                      <div key={k} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <span style={{ fontSize: FS.label, color: BC.t3, fontWeight: 600 }}>{parResultLabel(fmtId, k)}</span>
                        <input
                          type="number" step="1"
                          value={val(k)}
                          onChange={e => {
                            const v = e.target.value;
                            const apply = () => setRung(k, v);
                            if (warnFinalPoints(apply)) return;
                            apply();
                          }}
                          onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                          style={{ ...NumInputStyle, width: 40 }} />
                      </div>
                    ))}
                  </div>
                  {/* The rungs are labelled Eagle/Birdie/Par/… and hold the
                      number each pays — the sentence that used to restate that
                      is gone, and so is Tilt's escalating-multiplier rule,
                      which belongs to the format rather than to these boxes. */}
                </div>
              );
            })()}

            {/* ══ FORM OF PLAY + POINTS AT STAKE ════════════════════════
                The second scoring axis: how the hole numbers settled above
                turn into points. Three ways, and golf has names for all of
                them:
                  • Match  — the side that wins more holes takes each pot.
                  • Medal  — the running total over each segment takes it:
                             fewest net strokes, most dots on Double Dot, most
                             points on Stableford. Stored as "stroke", which
                             predates the label.
                  • Points — every HOLE is its own pot, worth what its nine is
                             worth. No segments and no pots to wait on; a hole
                             pays the moment it's played.

                Match and Medal split into Single vs Nassau and share the
                nassau {front,back,overall} pots:
                  • Nassau → three segments (F9 / B9 / OVR)
                  • Single → one 18-hole pot worth `value` (overall-only)
                Points has neither — it asks what a hole is worth on each nine
                instead, which is the Bourbon Cup's final round: 1 a hole out,
                2 a hole in, 27 on the round.

                Note there is no "Team" here any more. It used to sit on this
                row while actually deciding the OTHER axis, which is how a Team
                Best Ball round could be told to score each hole off one player
                and silently drop its counts. It now lives under HOLE SCORING,
                where it belongs, and rounds stored with the old combined value
                still read correctly (see constants.resolveScoring).

                Both fields live on the ROUND and nowhere else — App reads them
                off the round doc when enriching matches, so a change here takes
                effect on every match in the round immediately. */}
            {(() => {
              const isSingle = (nassau.front || 0) === 0 && (nassau.back || 0) === 0;
              const perHole = isPointsPerHole(scoringType);
              const hp = resolveHolePoints(holePoints);
              const pill = (active, disabled) => ({
                padding: "4px 12px 6px", fontSize: FS.label, fontWeight: 700,
                cursor: disabled ? "not-allowed" : "pointer",
                ...segThumb(active, { compact: true }),
                ...(disabled && !active ? { color: BC.t3 + ALPHA.line } : null),
              });
              const numField = (k, lbl) => (
                <div key={k} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                  <span style={{ fontSize: FS.label, color: BC.t3, flexShrink: 0 }}>{lbl}</span>
                  {/* String(), not the raw number, and it is load-bearing.
                      React reconciles a number input with a LOOSE compare
                      (`node.value != props.value`), so with a number here
                      "02" != 2 is FALSE and the DOM is never corrected: a
                      director tapping a field reading 0 and typing 2 was left
                      looking at "02" for good. The stored value was 2 the
                      whole time — only the box lied, which is the worse half.
                      Against a string the compare is "02" != "2", which is
                      true, and React writes the corrected value back. The
                      hole-points field beside this one always did it. */}
                  <input type="number" step="0.5" min="0" value={String(nassau[k])}
                    onChange={e => {
                      const v = parseFloat(e.target.value) || 0;
                      const apply = () => setNassau(n => ({ ...n, [k]: v }));
                      if (warnFinalPoints(apply)) return;
                      apply();
                    }}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    style={{ ...NumInputStyle, width: 44 }} />
                </div>
              );
              // Same box, pointed at the hole values instead of the pots.
              const holeField = (k, lbl, hint) => (
                <div key={k} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                  <span title={hint} style={{ fontSize: FS.label, color: BC.t3, flexShrink: 0 }}>{lbl}</span>
                  <input type="number" step="0.5" min="0" value={String(hp[k])}
                    onChange={e => {
                      const v = e.target.value;
                      const apply = () => setHolePoints({ ...hp, [k]: v });
                      if (warnFinalPoints(apply)) return;
                      apply();
                    }}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    style={{ ...NumInputStyle, width: 44 }} />
                </div>
              );
              // Which forms this format offers. Only the accrual axis changes
              // with the format — the running total is strokes on most, dots on
              // Double Dot, points on Stableford and Tilt — so the pill is
              // called "Stroke" only where that is what it counts, and "Total"
              // everywhere else. A director who read "Medal" on a Double Dot
              // round had every reason to think it meant strokes.
              //
              // That naming is why the sentence that used to sit under these
              // pills is gone: the label is the explanation now. Keep it that
              // way — a pill that needs a paragraph is a pill with the wrong
              // name on it.
              const offered = formsFor(formRound.format);
              const current = resolveFormOfPlay(formRound.format, scoringType);
              return (
                <>
                  <RoundSectionHeading>
                    FORM OF PLAY
                  </RoundSectionHeading>
                  <div style={{ ...segTrack({ compact: true }), alignSelf: "flex-start", width: "fit-content", marginBottom: 5 }}>
                    {offered.map(f => (
                      <button key={f} onClick={() => { if (finalScoringLocked()) return; setScoringType(f); }} title={describeFormOfPlay(f, formRound.format)}
                        style={pill(current === f, roundIsFinal)}>{formOfPlayLabel(f, formRound.format)}{current === f && <SegRule compact />}</button>
                    ))}
                  </div>

                  <RoundSectionHeading>
                    POINTS AT STAKE
                  </RoundSectionHeading>
                  <div style={{ marginBottom: 12 }}>
                    {/* Single vs Nassau — pots only, so a Points round has no
                        use for it and it stands down rather than sitting there
                        offering a choice that changes nothing. */}
                    {!perHole && (
                      <div style={{ ...segTrack({ compact: true }), width: "fit-content", marginBottom: 8 }}>
                        <button onClick={() => {
                          const apply = () => setNassau(n => ({ front: 0, back: 0, overall: n.overall || 1 }));
                          if (warnFinalPoints(apply)) return;
                          apply();
                        }} title="One pot for the 18-hole result" style={pill(isSingle, false)}>Single</button>
                        <button onClick={() => {
                          const apply = () => setNassau(n => ({ front: n.front || 1, back: n.back || 1, overall: n.overall || 1 }));
                          if (warnFinalPoints(apply)) return;
                          apply();
                        }} title="Three independent pots — front nine, back nine, and the overall match" style={pill(!isSingle, false)}>Nassau</button>
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      {perHole
                        ? [
                            holeField("front", "F9", "What one front-nine hole is worth"),
                            holeField("back", "B9", "What one back-nine hole is worth"),
                            <span key="tot" style={{ fontSize: FS.label, color: BC.t3, fontWeight: 600 }}>
                              a hole
                            </span>,
                          ]
                        : isSingle
                          ? numField("overall", "Value")
                          : [["front", "F9"], ["back", "B9"], ["overall", "OVR"]].map(([k, lbl]) => numField(k, lbl))}
                    </div>
                  </div>
                </>
              );
            })()}

            {/* ── The Final Countdown ────────────────────────────────────
                The Bourbon Cup's closing round is played in the dark: scored
                live on the course like any other, shown to nobody until
                everyone is back at the house and the holes are turned over
                one at a time on the television. See lib/reveal.js and
                components/FinalCountdown.

                It is a per-round switch rather than a property of the format
                because sealing a round is a decision about the DAY, not about
                how a hole is scored. It opens ON for Team Best Ball and OFF
                for everything else.

                ON IS NOT OPTIONAL ON A LIVE TEAM BEST BALL ROUND, and Off is
                refused there — see canUnseal in lib/reveal, which is the same
                decision the board reads, so the switch cannot say one thing
                while the leaderboard does another. One tap here in February,
                on a form that auto-saves, put round 4's cup points live on
                sixteen phones; the switch comes back the moment the round is
                final, which is the only time turning it off answers a real
                question.

                What is NOT here: how far the countdown has got. That is driven
                from the Leaderboard, in front of the room, and putting it on
                a tab that auto-saves would make giving the ending away a
                side effect of editing a tee time. */}
            <RoundSectionHeading
              badge={sealWarning(roundFormat || storedRound.format, sealed, roundIsFinal)
                ? <SealOffWarning />
                : null}
            >
              THE FINAL COUNTDOWN
            </RoundSectionHeading>
            {(() => {
              const pill = (active) => ({
                padding: "4px 12px 6px", fontSize: FS.label, fontWeight: 700, cursor: "pointer",
                ...segThumb(active, { compact: true }),
              });
              // The one control on this tab that still writes on a FINAL
              // round. Everything else here allocates strokes or prices a
              // match, and a finished round answers to its snapshot for all
              // of that — but the seal decides only whether a result has been
              // SHOWN, and by the time the reveal matters the round is always
              // over. Locking it with the rest would mean a director who left
              // round 4 open had no way back but the Firebase console.
              //
              // It writes directly rather than through the auto-save, because
              // that path stands down entirely on a final round.
              const setSeal = (next) => {
                setSealed(next);
                if (!roundIsFinal) return;
                onSetRound({
                  id: editionDocId(`bc_round_${editRound}`),
                  tournament_id: TOURNAMENT_ID,
                  round_number: editRound,
                  sealed: next,
                });
              };
              // Off is refused while the closing round is still live. Drawn
              // and disabled rather than removed: the switch keeps its shape,
              // so the tab does not reflow when a round is finalized, and the
              // position the director cannot pick is the one he can see is
              // unavailable. The title says why — a tooltip rather than a line
              // under the switch, which is where this control's prose already
              // went once.
              // The same `roundFormat || storedRound.format` the save payload
              // reads: the form's own field is empty for the render before the
              // seed effect lands, and an empty format is not a seal-default
              // one — so asking it raw would flash an enabled Off on the one
              // frame nobody is looking at but the tests are.
              const offAllowed = canUnseal(roundFormat || storedRound.format, roundIsFinal);
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ ...segTrack({ compact: true }), width: "fit-content", marginBottom: 8 }}>
                    <button
                      onClick={() => offAllowed && setSeal(false)}
                      disabled={!offAllowed}
                      title={offAllowed
                        ? "Scored and shown live, like every other round"
                        : "The closing round is played sealed. Available once the round is final."}
                      style={{ ...pill(!sealed), ...(offAllowed ? null : { cursor: "not-allowed", opacity: 0.4 }) }}
                    >
                      Off{!sealed && <SegRule compact />}
                    </button>
                    <button onClick={() => setSeal(true)} title="Sealed all day, revealed hole by hole at the house" style={pill(sealed)}>
                      On{sealed && <SegRule compact />}
                    </button>
                  </div>
                  {/* ── No essay under the switch ──────────────────
                      It printed three bullets spelling out every guarantee ON
                      makes — each side sees only its own numbers, the board
                      holds until eighteen and a finalize, the countdown is the
                      only screen that walks — and a fourth line under them
                      reporting how far the reveal had got and where to drive
                      it from.

                      Four lines of prose under a two-position switch, on a tab
                      whose whole job is to be got through quickly. A director
                      setting this up has read it once; every time after that it
                      is furniture between him and the tee times. The switch
                      says On, which is what he came here to check, and the
                      behaviour it describes is the same behaviour whether or
                      not the paragraph is on screen.

                      The reveal's own progress lives where the reveal does —
                      on the Leaderboard, in front of the room — and it was
                      deliberately taken off this tab once before, for the
                      reason still written above the toggle: this form
                      auto-saves, and a countdown state reported here invites
                      somebody to act on it from a screen that should not be
                      driving the ceremony at all. */}
                </div>
              );
            })()}

            {/* ── Handicap ───────────────────────────────────────────────
                Every stroke in the round comes from this one row, in the
                order it reads: the ALLOWANCE decides how much of each
                player's Course Handicap comes to the tee at all, then LOW MAN
                / ALL decides whether they play the difference off the lowest
                figure in the match or the whole thing. Both are handicap
                terms; they belong on one line, in the order they're applied.

                The allowance is OFF until the director turns it on — one that
                switched itself on would be taking strokes off a round nobody
                configured, and the director would have no reason to go
                looking for it. Off means 100%: full handicaps, as before
                allowances existed.

                ON prefills what the FORMAT calls for, and the format decides
                what it even asks (see constants.FORMATS):
                  • ALL — one percentage, every player.
                  • LOW / HIGH — the low handicap on each side plays off the
                    first, their partner off the second. This is the shape for
                    the formats where a side effectively plays one ball.
                Both settings are stored on the round doc and frozen into the
                lock snapshot. */}
            <RoundSectionHeading>
              HANDICAPS
            </RoundSectionHeading>
            {(() => {
              const fmtId = formRound.format;
              const fmt = FORMATS.find(f => f.id === fmtId);
              const prefill = allowanceDefaultFor(fmtId);       // what ON starts at
              const cur = resolveAllowance(fmtId, allowance);   // what the round scores with
              const on = cur.enabled;
              // Field values read from the RAW state when the director has
              // typed something, so clearing a box leaves it empty instead of
              // snapping back mid-keystroke. An empty box resolves to the
              // format's prefill when the round is saved.
              const fieldVal = (k) => {
                const v = allowance?.[k];
                return v === undefined || v === null ? String(prefill[k]) : String(v);
              };
              const setField = (k, v) => setAllowance(prev => ({ ...prefill, ...(prev || {}), enabled: true, [k]: v }));
              // Same pill as the SCORING toggles, so neither toggle on this
              // row changes shape by moving rows.
              const pctPill = (active, disabled = false) => ({
                padding: "4px 12px 6px", fontSize: FS.label, fontWeight: 700,
                cursor: disabled ? "not-allowed" : "pointer",
                ...segThumb(active, { compact: true }),
              });
              const pctField = (k, lbl, hint) => (
                <div key={k} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span title={hint} style={{ fontSize: FS.label, color: BC.t3, flexShrink: 0, fontWeight: 600 }}>{lbl}</span>
                  <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                    <input
                      type="number" step="5" min="0" max="150"
                      disabled={roundIsFinal}
                      value={fieldVal(k)}
                      onChange={e => setField(k, e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                      style={{
                        ...NumInputStyle, padding: "4px 16px 4px 6px", width: 58,
                        opacity: roundIsFinal ? 0.5 : 1, cursor: roundIsFinal ? "not-allowed" : "text",
                      }} />
                    <span style={{ position: "absolute", right: 6, fontSize: FS.label, color: BC.t3, pointerEvents: "none" }}>%</span>
                  </div>
                </div>
              );
              // ON adopts the format's recommended figures rather than an
              // empty form — a director who wants the standard terms is one
              // tap away, and one who doesn't has somewhere to type over.
              const setOn = (next) => {
                if (roundIsFinal) return;
                setAllowance(next ? { enabled: true, ...prefill } : { enabled: false });
              };
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {/* Named ALLOWANCE, not HANDICAP: the section heading
                        already says handicaps, and this control is specifically
                        the allowance — the percentage of Course Handicap that
                        comes to the tee. The pair beside it is the other half. */}
                    <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold, flexShrink: 0 }}>ALLOWANCE</div>
                    {/* Allowance off/on. First on the row because it decides
                        whether the percentages beside it exist at all. */}
                    <div style={segTrack({ compact: true })}>
                      <button onClick={() => setOn(false)}
                        title={cur.shared
                          ? `No allowance — the side plays one ball off both partners' full Course Handicaps added together`
                          : "No allowance — every player plays their full Course Handicap"}
                        style={pctPill(!on, roundIsFinal)}>Off{!on && <SegRule compact />}</button>
                      <button onClick={() => setOn(true)}
                        title={`Reduce handicaps — ${fmt?.label || "this format"} plays off ${describeAllowance(resolveAllowance(fmtId, { enabled: true, ...prefill }))}`}
                        style={pctPill(on, roundIsFinal)}>On{on && <SegRule compact />}</button>
                    </div>
                    {on && (cur.split
                      ? [
                          pctField("low", "LOW", "The lower Course Handicap on each side"),
                          pctField("high", "HIGH", "The higher Course Handicap on each side"),
                        ]
                      : pctField("pct", "ALL", "Applied to every player's Course Handicap"))}
                    {/* Low Man / All — the second half of the same decision,
                        sitting immediately after the percentages so the row
                        reads in the order the two are applied. Deliberately
                        NOT pushed to the right edge: a split allowance fills
                        the row and the toggle wraps, and a lone toggle
                        right-aligned on its own line reads as orphaned rather
                        than as the continuation it is. */}
                    <div style={segTrack({ compact: true })}>
                      {[["low_man", "Low Man"], ["full", "All"]].map(([val, lbl]) => (
                        <button key={val}
                          onClick={() => setHandicapMode(prev => ({ ...prev, [editRound]: val }))}
                          title={val === "low_man"
                            ? "Everyone plays the difference off the lowest Course Handicap in the match"
                            : "Everyone plays their full Course Handicap"}
                          style={pctPill((handicapMode[editRound] || "low_man") === val)}>{lbl}{(handicapMode[editRound] || "low_man") === val && <SegRule compact />}</button>
                      ))}
                    </div>
                  </div>
                  {/* The one case the tooltips can't carry on their own: a
                      side that plays ONE ball has a team handicap of its
                      partners added together, so leaving the allowance off
                      hands out a number nobody would have chosen. Said only
                      where it applies, and only while it applies. */}
                  {!on && cur.shared && (
                    <div style={{ fontSize: FS.label, color: BC.amberInk, lineHeight: 1.5, marginTop: 5 }}>
                      One ball per side — with no allowance each side plays both partners' handicaps added together.
                    </div>
                  )}
                  {/* The "normally played off 90%" recommendation that used to
                      print here when the allowance was Off is gone. Off is a
                      legitimate choice, and a line second-guessing it appeared
                      on most rounds — the On button's own default still puts
                      the recommended figure one tap away.

                      The shared-ball line above is NOT this and stays: it
                      reports what the round will actually do (add both
                      partners' full handicaps together), which no control on
                      the page shows. */}
                  {/* The allowance is frozen into the same snapshot the
                      handicaps are (buildRoundLockDoc stores it raw), so it
                      answers to the same two acts — which is why this line
                      names them rather than ending at "will not move it". It
                      used to, and that was true only because there was
                      nothing anywhere that could move it. */}
                  {roundIsLocked && (
                    <div style={{ fontSize: FS.label, color: roundIsFinal ? BC.danger : BC.amberInk, marginTop: 4 }}>
                      Round {editRound} is {roundIsFinal ? "final" : "locked"} — its allowance is frozen.{" "}
                      {roundIsFinal
                        ? "Reopen the round first — Finalize Round, at the top of this tab — then recalculate."
                        : "Change it here, then tap Recalculate at the foot of HANDICAPS to score the round off it."}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Per-player handicap overrides and tee assignments. */}
            <RoundSectionHeading>
              PLAYERS
            </RoundSectionHeading>
            <div style={{ marginBottom: 14 }}>
              {/* Column headers carry the rest.
                  No lock banner here — touching a control on a locked/final
                  round raises warnRoundLocked's popup instead. */}
              {tPlayers.length === 0 && <div style={{ fontSize: FS.small, color: BC.t3 }}>No players added yet.</div>}
              {tPlayers.length > 0 && (() => {
                const tr2h = tRounds.find(t => t.round_number === editRound);
                const course2h = courses.find(c => c.id === tr2h?.course_id);
                const tees2h = course2h?.tee_boxes || [];
                // Grid: name | HI | round-CH input | one tee swatch | delta.
                // Fixed width now — it used to widen by one column per tee on
                // the course, so a five-tee course pushed the name to nothing.
                const gridCols = ROUND_PLAYER_COLS;
                const assignedH = teeAssignments[editRound] || {};
                const teeOf = (pid) => assignedH[pid] || tees2h[0]?.name;

                // ── Everyone plays ──
                // Sixteen players onto the White tees was sixteen taps, and
                // the round-by-round reality is that a field plays one tee and
                // a handful move off it. So the whole field is one tap and the
                // exceptions stay individual: this writes every player, and
                // any per-player dot below still overrides its own row after.
                //
                // Each player gets the same CH-delta badge a single tee tap
                // raises — a field-wide change moves everyone's strokes, which
                // is exactly when seeing the movement matters most.
                // The section's own segmented pill — the same thumb every
                // toggle in the round form is drawn with (segThumb), a rung
                // smaller because it rides on a column-header line.
                const teePill = (active) => ({
                  padding: "3px 10px 5px", fontSize: FS.micro, fontWeight: 700,
                  cursor: roundIsFinal ? "not-allowed" : "pointer",
                  ...segThumb(active, { compact: true }),
                });
                // What the field is mostly playing, and therefore what One tee
                // adopts. The first tee on the card is the fallback: it is
                // what an unassigned player is already treated as everywhere
                // else on this screen (`teeOf` above).
                const fieldTee = (() => {
                  const counts = {};
                  tPlayers.forEach(p => {
                    const t = teeOf(p.player_id);
                    if (t) counts[t] = (counts[t] || 0) + 1;
                  });
                  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
                  return best ? best[0] : tees2h[0]?.name;
                })();

                const assignAllTees = (teeName) => {
                  if (roundIsFinal) return;
                  const newTee = tees2h.find(t => t.name === teeName);
                  tPlayers.forEach(p => {
                    const oldTee = tees2h.find(t => t.name === teeOf(p.player_id));
                    if (!oldTee || !newTee || oldTee.name === newTee.name) return;
                    const hi = getEffectiveHI(p.player_id, tPlayers);
                    const chOf = (t) => calcCH(hi, t.slope || 113, t.rating || 72, t.par || 72);
                    showChDelta(`tee_${editRound}_${p.player_id}`, chOf(newTee) - chOf(oldTee));
                  });
                  setTeeAssignments(prev => {
                    const next = { ...(prev[editRound] || {}) };
                    tPlayers.forEach(p => { next[p.player_id] = teeName; });
                    return { ...prev, [editRound]: next };
                  });
                };

                return (
                  <div>
                    {/* ── Everyone plays ───────────────────────────────────
                        The field-wide tee is the CONTROL now, not a shortcut
                        sitting above sixteen identical rows of dots. A field
                        plays one tee and a handful move off it, so this is the
                        decision; the exceptions are made per player, behind a
                        tap, on the row they belong to.

                        Shaped like WBC's: swatch, name and the slope/rating
                        that is the reason to pick one tee over another. It was
                        a row of bare dots, which asked the director to know
                        which colour meant which tee before they could choose. */}
                    {tees2h.length > 0 && (
                      <div style={{ marginBottom: 10 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 5 }}>
                          <div style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Everyone plays</div>
                          {/* ── One tee ──
                              On, the tee below is the ONLY tee: every row's
                              swatch stops being a control, so the field cannot
                              drift a player at a time. Turning it on collapses
                              the field onto whatever most of it is already
                              playing — a switch called "one tee" that leaves
                              three men on the golds would be a label, not a
                              setting — and the CH deltas that lands are the
                              same ones a field-wide tap raises, because it is
                              the same move.
                              Off is the default and nothing about a round
                              changes as it goes off: the exceptions that were
                              already there are still there. */}
                          <div style={{ ...segTrack({ compact: true }), width: "fit-content" }}>
                            <button
                              onClick={() => { if (roundIsFinal) { warnRoundLocked(); return; } setUniformTee(false); }}
                              title="Each player's tee can be set on their own row"
                              style={teePill(!uniformTee)}>Any tee{!uniformTee && <SegRule compact />}</button>
                            <button
                              onClick={() => {
                                if (roundIsFinal) { warnRoundLocked(); return; }
                                setTeeRowOpen(null);
                                assignAllTees(fieldTee);
                                setUniformTee(true);
                              }}
                              title="The whole field plays one tee — individual rows are locked"
                              style={teePill(uniformTee)}>One tee{uniformTee && <SegRule compact />}</button>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 4 }}>
                          {tees2h.map((tee, ti) => {
                            // Lit only when the whole field is genuinely on this
                            // tee — so the row doubles as the answer to "is
                            // anyone off the default?" without opening a row.
                            const allOn = tPlayers.length > 0 && tPlayers.every(p => teeOf(p.player_id) === tee.name);
                            return (
                              <button key={tee.name} disabled={roundIsFinal}
                                onClick={() => assignAllTees(tee.name)}
                                style={{
                                  flex: 1, minWidth: 0, padding: "7px 3px", borderRadius: 8,
                                  cursor: roundIsFinal ? "not-allowed" : "pointer",
                                  background: allOn ? BC.amber + ALPHA.wash : BC.inp,
                                  border: `1px solid ${allOn ? BC.amber : BC.bdr}`,
                                  opacity: roundIsFinal ? 0.5 : 1,
                                  display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
                                  transition: "background 0.15s ease, border-color 0.15s ease",
                                }}>
                                <TeeSwatch tee={tee} index={ti} size={16} round active={allOn} />
                                <span style={{ fontSize: FS.micro, fontWeight: 700, color: allOn ? BC.amberInk : BC.t2, maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tee.name}</span>
                                <span style={{ fontSize: FS.micro, color: BC.t3, lineHeight: 1 }}>{tee.slope}/{tee.rating}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: gridCols, gap: 4, padding: "0 2px", marginBottom: 4, alignItems: "center" }}>
                      <div />
                      <div style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 700, textAlign: "center", lineHeight: 1.2 }}>HI</div>
                      <div style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 700, textAlign: "center" }}>Round CH</div>
                      {tees2h.length > 0
                        ? <div style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 700, textAlign: "center" }}>Tee</div>
                        : null}
                      <div />
                    </div>
                  </div>
                );
              })()}
              {[teams.A, teams.B].map((team, teamIdx) => (
                <div key={team.id} style={{ marginBottom: 4 }}>
                  {teamIdx === 1 && <div style={{ height: 1, background: BC.bdr, margin: "6px 0 8px" }} />}
                  {realPlayers(tPlayers).filter(p => p.team === team.id).map(p => {
                    // A locked round answers to its snapshot, same as scoring
                    // does (getRoundCH) — otherwise this column drifts away
                    // from what the round actually played on the moment
                    // anyone edits the Players tab or a GHIN sync runs,
                    // while the frozen scoring underneath never moves. null
                    // on an open round, where live index/tee data still
                    // decides everything below.
                    const lockedRow = lockedPlayerRow(roundLocks, editRound, p.player_id);
                    // Effective INDEX (player-level override ?? GHIN/base). Shown
                    // for reference; the per-round control below overrides the CH.
                    const hiOverridden = p.hi_override != null && String(p.hi_override).trim() !== "";
                    const effHI = lockedRow?.hi ?? (hiOverridden ? p.hi_override : p.handicap_index);
                    // ...and when that frozen figure has stopped agreeing with
                    // the roster, the row says so. A GHIN sync writes
                    // `handicap_index`, the Players tab takes the new number
                    // immediately, and this column correctly goes on printing
                    // the old one — which read as a broken screen, because
                    // nothing on it named the gap or the way to close it.
                    const drift = hiDriftBy[p.player_id];
                    const override = hcpOverrides[editRound]?.[p.player_id]; // per-round CH override
                    const hasOverride = override !== undefined && override !== "";
                    const tr2 = tRounds.find(t => t.round_number === editRound);
                    const course2 = courses.find(c => c.id === tr2?.course_id);
                    const tees2 = course2?.tee_boxes || [];
                    const assignments2 = teeAssignments[editRound] || {};
                    const currentTee2 = assignments2[p.player_id] || tees2[0]?.name;
                    // The CH the app WOULD calculate for this player/round from the
                    // effective index + assigned tee. Used as the input placeholder
                    // and as the baseline the override delta is measured against.
                    // Frozen to the lock's own final answer once one exists — see
                    // lockedRow above.
                    const calcedCH = lockedRow?.ch ?? (course2 ? calcCHForCourse(parseFloat(effHI) || 0, course2, currentTee2) : null);
                    // A manual CH is a standing condition, not an event: for as
                    // long as one is in force, the arrow states how far the round
                    // is being played from the calculated handicap. So it is
                    // derived from the override itself and lives exactly as long
                    // as the override does — including across a reload, where a
                    // notification-style badge would have shown nothing at all.
                    const overrideCH = hasOverride ? parseFloat(override) : NaN;
                    const overrideDelta = (Number.isFinite(overrideCH) && calcedCH != null)
                      ? overrideCH - calcedCH
                      : null;
                    const assignTee2 = (teeName) => {
                      const oldTee = tees2.find(t => t.name === (assignments2[p.player_id] || tees2[0]?.name));
                      const newTee = tees2.find(t => t.name === teeName);
                      if (oldTee && newTee) {
                        const oldCH = calcCH(parseFloat(effHI)||0, oldTee.slope||113, oldTee.rating||72, oldTee.par||72);
                        const newCH = calcCH(parseFloat(effHI)||0, newTee.slope||113, newTee.rating||72, newTee.par||72);
                        showChDelta(`tee_${editRound}_${p.player_id}`, newCH - oldCH);
                      }
                      setTeeAssignments(prev => ({ ...prev, [editRound]: { ...(prev[editRound]||{}), [p.player_id]: teeName } }));
                    };
                    // Is this player off whatever the field is playing? The
                    // collapsed row shows one swatch, so an exception has to
                    // look different from the default or it disappears.
                    //
                    // Measured against the most-played tee rather than "does
                    // everyone match" — the latter marks the whole field amber
                    // the moment one person moves, which says the opposite of
                    // what it should. On an even split nothing is the minority
                    // and nothing is marked.
                    const teeCounts = {};
                    tPlayers.forEach(x => {
                      const t = assignments2[x.player_id] || tees2[0]?.name;
                      if (t) teeCounts[t] = (teeCounts[t] || 0) + 1;
                    });
                    const maxTeeCount = Math.max(0, ...Object.values(teeCounts));
                    const offField = tees2.length > 0 && (teeCounts[currentTee2] || 0) < maxTeeCount;
                    const teeOpen = teeRowOpen === p.player_id;
                    return (
                      <div key={p.player_id}>
                      <div style={{ display: "grid", gridTemplateColumns: ROUND_PLAYER_COLS, gap: 4, alignItems: "center", marginBottom: 3 }}>
                        <div style={{ fontSize: FS.small, color: playerNameColor(), fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                        {/* FS.small, the same as the name and the CH box
                            beside it: the three read as one row of a table,
                            and a 10px index next to a 12px name read as a
                            footnote on it.

                            The drift mark under it is amber rather than the
                            green/red a CH delta is drawn in — this is not a
                            stroke the round gained or lost, it is a number
                            that has gone out of date, and amber is what every
                            other exception on this row is marked with. The
                            arrow is the direction the ROSTER moved, so it
                            points the same way as the badge a tee change
                            raises. */}
                        <div
                          title={drift
                            ? `Frozen at ${fmtHI(drift.frozen)} when the round locked — the roster now reads ${fmtHI(drift.live)}`
                            : (hiOverridden ? `Index override (base ${p.handicap_index})` : undefined)}
                          style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1.15 }}>
                          {/* `fmtHI` on the way out only — `effHI` stays the
                              stored number because calcCHForCourse below reads
                              it, and parseFloat("+2.1") is 2.1, which is the
                              wrong side of scratch. The column printed the raw
                              value, so the one man off a plus read "-2.1" here
                              and "+2.1" on every screen a golfer sees; beside a
                              drift mark whose tooltip names both figures, that
                              contradiction is on one row. */}
                          <span style={{ fontSize: FS.small, color: hiOverridden ? BC.amberInk : BC.t3, fontWeight: hiOverridden ? 700 : 400 }}>{fmtHI(effHI)}{hiOverridden ? "*" : ""}</span>
                          {drift && (
                            <span style={{ fontSize: FS.micro, fontWeight: 800, color: BC.amberInk, whiteSpace: "nowrap" }}>
                              {drift.delta > 0 ? "▲" : "▼"}{Math.abs(drift.delta)}
                            </span>
                          )}
                        </div>
                        <input
                          type="number" step="1"
                          // readOnly (not disabled) when final so the tap still
                          // fires onFocus and the popup can explain the block.
                          readOnly={roundIsFinal}
                          onFocus={() => warnRoundLocked()}
                          value={hasOverride ? override : ""}
                          onChange={e => {
                            if (roundIsFinal) return;
                            setHcpOverrides(prev => ({ ...prev, [editRound]: { ...(prev[editRound]||{}), [p.player_id]: e.target.value } }));
                          }}
                          placeholder={calcedCH != null ? String(calcedCH) : "CH"}
                          // FS.lead, not FS.small: this is a typed field on a
                          // roster row and iOS zooms the page on anything under
                          // 16px. Condensed with padding, per the rule beside
                          // the FS scale in theme.js.
                          style={{ padding: "4px 6px", background: hasOverride ? BC.amber + ALPHA.wash : BC.inp, border: `1px solid ${hasOverride ? BC.amber : BC.bdr}`, borderRadius: 6, color: hasOverride ? BC.amberInk : BC.t2, fontSize: FS.lead, fontWeight: hasOverride ? 700 : 400, outline: "none", textAlign: "center", opacity: roundIsFinal ? 0.5 : 1, cursor: roundIsFinal ? "not-allowed" : "text" }}
                        />
                        {/* One swatch: the tee this player is actually on, and
                            the way in to change it. A row of every tee on the
                            course, repeated down sixteen players, was the same
                            question asked sixteen times when the answer is
                            almost always "whatever the field is playing". */}
                        {tees2.length > 0 ? (
                          <button
                            // Under One tee this still takes the tap and still
                            // says why nothing happened, rather than being
                            // `disabled` — a dead swatch reads as a rendering
                            // fault, and the answer ("the field is on one
                            // tee") is one the director set and can undo two
                            // rows up. Same reasoning as the locked-round
                            // controls above.
                            onClick={() => {
                              if (uniformTee) { notify(`The whole field is on one tee — switch to Any tee to move ${p.name}`, "error"); return; }
                              setTeeRowOpen(teeOpen ? null : p.player_id);
                            }}
                            title={uniformTee
                              ? `${currentTee2 || "No tee"} — the whole field is on one tee`
                              : `${currentTee2 || "No tee"} — tap to change`}
                            style={{
                              background: "transparent", border: "none", padding: 0, cursor: uniformTee ? "not-allowed" : "pointer",
                              display: "flex", alignItems: "center", justifyContent: "center", gap: 1,
                              opacity: roundIsFinal ? 0.55 : 1,
                            }}>
                            <TeeSwatch
                              tee={tees2.find(t => t.name === currentTee2) || tees2[0]}
                              index={Math.max(0, tees2.findIndex(t => t.name === currentTee2))}
                              size={14} round active />
                            {/* The chevron is the affordance, so it goes when
                                the row is not a control — the swatch stays,
                                because which tee this man is on is still the
                                answer the column is there to give. */}
                            {!uniformTee && (
                              <span style={{
                                fontSize: FS.micro, lineHeight: 1,
                                // Amber only when this player is genuinely off
                                // whatever everyone else is on.
                                color: offField ? BC.amberInk : BC.t3,
                                transform: teeOpen ? "rotate(180deg)" : "none",
                                transition: "transform 0.15s ease",
                              }}>▾</span>
                            )}
                          </button>
                        ) : <div />}
                        {/* Standing override delta wins over the passing one a
                            tee change raises — once a manual CH is set the tee
                            no longer decides this player's strokes. */}
                        <div
                          title={overrideDelta != null ? `Manual CH ${overrideCH} — calculated is ${calcedCH}` : undefined}
                          style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {overrideDelta != null
                            ? <ChDeltaBadge delta={overrideDelta} />
                            : chDeltas[`tee_${editRound}_${p.player_id}`] !== undefined && (
                                <ChDeltaBadge delta={chDeltas[`tee_${editRound}_${p.player_id}`]} />
                              )}
                        </div>
                      </div>

                      {/* Expanded: this player's own tee. Same buttons as the
                          field-wide row above, so choosing a tee looks the same
                          whether it is for everyone or for one person — and it
                          carries the slope/rating, which is the whole reason
                          somebody is being moved off the field's tee. */}
                      {teeOpen && !uniformTee && tees2.length > 0 && (
                        // Right-aligned and sized to its contents, so the
                        // options land under the tee column they came out of
                        // rather than stretching the full width of the card.
                        // Stretched, each button was a third of the row wide
                        // and the group read as a new section instead of as
                        // this player's swatch, opened.
                        <div style={{ display: "flex", justifyContent: "flex-end", margin: "-1px 0 7px" }}>
                          <div style={{
                            display: "flex", gap: 3, maxWidth: "100%",
                            padding: "5px 6px", background: BC.inp, borderRadius: 8,
                            border: `1px solid ${BC.bdr}`,
                          }}>
                            {tees2.map((tee, ti) => {
                              const isAct = currentTee2 === tee.name;
                              // Not `disabled` when final — the tap must still
                              // land so warnRoundLocked can explain WHY nothing
                              // changes.
                              return (
                                <button key={tee.name}
                                  onClick={() => { if (warnRoundLocked()) return; assignTee2(tee.name); setTeeRowOpen(null); }}
                                  style={{
                                    // Content-width, shrinking only if a course
                                    // carries more tees than the row can hold.
                                    flex: "0 1 auto", minWidth: 0,
                                    padding: "4px 7px", borderRadius: 6,
                                    cursor: roundIsFinal ? "not-allowed" : "pointer",
                                    background: isAct ? BC.amber + ALPHA.wash : "transparent",
                                    border: `1px solid ${isAct ? BC.amber : BC.bdr}`,
                                    opacity: roundIsFinal ? 0.5 : 1,
                                    display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
                                  }}>
                                  <TeeSwatch tee={tee} index={ti} size={13} round active={isAct} />
                                  <span style={{ fontSize: FS.micro, fontWeight: 700, lineHeight: 1.1, color: isAct ? BC.amberInk : BC.t2, maxWidth: "100%", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tee.name}</span>
                                  <span style={{ fontSize: FS.micro, color: BC.t3, lineHeight: 1, whiteSpace: "nowrap" }}>{tee.slope}/{tee.rating}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* ── Recalculate ──────────────────────────────────────────
                The act that makes a correction to a REOPENED round actually
                reach the leaderboard, and the only thing in the app that
                moves a stroke in a round that has already been played.

                It is here rather than on the finalize sheet because it acts
                on the round this FORM is editing — a director has just
                changed an allowance, or a tee, or a handicap, and this is the
                next thing they need. The sheet acts on the round the field is
                playing; those are different questions (see the finalize
                button's note above).

                Every LOCKED round that is not final, and the two halves of
                that are separate decisions:

                  • a final round never shows it — the round must be reopened
                    first, which is what makes the amendment a real gate
                    rather than a speed bump.
                  • an ordinary locked round does. A round locks on its first
                    score, and from that moment the form below is editing
                    fields the scoring has stopped reading — a wrong tee spotted
                    on the third hole is exactly the case, and leaving it with
                    no way to land is the gate-with-no-door again, a day
                    earlier. What keeps it safe is not hiding the button but
                    the confirm behind it: the handicaps about to move, in
                    numbers, behind a typed RECALCULATE.

                The heading is the one thing that changes underneath it, and
                it has three readings — a round that was REOPENED is waiting on
                this and says so; a round whose frozen indexes the roster has
                since moved past counts them, which is the actual answer to
                "why does the HI column disagree with the Players tab"; and one
                that merely locked this morning is not waiting on anything.

                A round reopened purely to fix a typed score needs no tap here
                at all: the strokes were right, and the confirm says so rather
                than moving anything. */}
            {canRecalc && onRecalculateRound && (
              <div style={{
                marginTop: 12, padding: "10px 12px", borderRadius: 10,
                background: BC.card, border: `1px solid ${BC.amber}${ALPHA.line}`,
              }}>
                <div style={{ fontSize: FS.small, fontWeight: 700, color: BC.amberInk, marginBottom: 4 }}>
                  {wasReopened
                    ? `Round ${editRound} was reopened`
                    : hiDrift.length
                      ? `Round ${editRound} is scoring on ${hiDrift.length} index${hiDrift.length === 1 ? "" : "es"} the roster has moved past`
                      : `Round ${editRound}'s handicaps are frozen`}
                </div>
                {/* The one line, and it is the asymmetry this whole flow was
                    built around: strokes are frozen, points are not. A
                    director who taps this to land a corrected Nassau pot is
                    re-scoring a played round for nothing. Everything else the
                    card could say is either in the heading above it or in the
                    confirm behind it, which prints the actual numbers. */}
                <div style={{ fontSize: FS.label, color: BC.t3, lineHeight: 1.45, marginBottom: 9 }}>
                  Scores and point values are already live — this is only for a handicap,
                  an allowance, a tee or the course.
                </div>
                <button onClick={doRecalculate} disabled={recalcBusy} style={{
                  width: "100%", padding: "9px 0", borderRadius: 8,
                  background: "transparent", border: `1px solid ${BC.amber}${ALPHA.line}`,
                  color: BC.amberInk, fontSize: FS.small, fontWeight: 800,
                  cursor: recalcBusy ? "default" : "pointer", opacity: recalcBusy ? 0.6 : 1,
                  fontFamily: FONT,
                }}>
                  {recalcBusy ? "Working…" : `Recalculate Round ${editRound} handicaps`}
                </button>
              </div>
            )}

            {/* Auto-save status. Stands in for the old Save button: the
                only thing a director still needs from it is confidence
                that the edit landed.

                A final round used to read "changes are not saved", which was
                the truth about a form that took the change anyway. Now it says
                what is actually frozen, and the save states underneath it are
                the same ones every other round gets — because a final round
                does save what it lets you edit. See savedRound. */}
            {(() => {
              const phase = autoSave?.round === editRound ? autoSave.phase : null;
              const [text, color] = phase === "error"
                ? [`Round ${editRound} could not be saved — retrying on your next edit`, BC.danger]
                : phase === "saving" || (roundDirty && formSeeded)
                  ? ["Saving…", BC.amberInk]
                  : phase === "saved"
                    ? [`Round ${editRound} saved`, BC.t3]
                    : roundIsFinal
                      // "its scoring and handicaps are frozen" was true of the
                      // format and the handicaps and false of the thing a
                      // director actually comes here to change on a finished
                      // round. Naming what IS live is the useful half.
                      ? [`Round ${editRound} is final — only point values are live`, BC.t3]
                      : ["Changes save automatically", BC.t3];
              return (
                <div style={{
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                  padding: "8px 0 2px", fontSize: FS.label, fontWeight: 700, letterSpacing: 0.5, color,
                }}>
                  <span style={{
                    width: 6, height: 6, borderRadius: "50%", flexShrink: 0,
                    background: color, opacity: color === BC.t3 ? 0.5 : 1,
                  }} />
                  {text}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {tab === "matches" && (
        <MatchSetup
          round={matchRound}
          setRound={setMatchRound}
          tournamentRounds={tournamentRounds}
          tRounds={tRounds}
          courses={courses}
          tPlayers={tPlayers}
          matches={matches}
          teams={teams}
          teamNames={teamNames}
          hcpOverrides={hcpOverrides}
          teeAssignments={teeAssignments}
          roundLocks={roundLocks}
          storedGroups={groupsFromDb?.[matchRound] || null}
          onSaveGroups={onSaveGroups}
          onSetMatch={onSetMatch}
          notify={notify}
          confirm={confirm}
          holeData={holeData}
          onDiscardRoundScores={onDiscardRoundScores}
        />
      )}

      {/* ── Course library, opened from a round ──────────────────────
          Assigning a course is a ROUND decision, so the library opens over
          the round it acts on rather than making you leave the round you were
          setting up, work an R1–R4 grid against a flat list, and navigate
          back. The list itself is shared with the Courses card on the Event
          tab — same component, same editor; see CourseLibrary.

          One search box, always open, covering both halves. "Do I already
          have this one?" and "can I find it?" are the same typing, and the
          "+ Add Course" toggle hid the second question behind a control you
          had to know to press. */}
      {coursePicker && (
        <Popup onClose={() => setCoursePicker(false)} maxWidth={460} padding={0} outerPadding={12} portal zIndex={450}
          innerStyle={{ background: BC.card, border: `1px solid ${BC.amber}${ALPHA.line}`, borderRadius: 16 }}>
          <CourseLibrary
            mode="round"
            editRound={editRound}
            rounds={tournamentRounds}
            courses={courses}
            tRounds={tRounds}
            libraryCourses={libraryCourses}
            search={courseSearch}
            onSearch={doCourseSearch}
            stateFilter={courseStateFilter}
            onStateFilter={s => { setCourseStateFilter(s); if (courseSearch.trim().length >= 2) doCourseSearch(courseSearch, s); }}
            searchLoading={searchLoading}
            searchResults={searchResults}
            onRowTap={async (c) => { await assignCourseToRound(editRound, c.id); setCoursePicker(false); }}
            onAssign={assignCourseToRound}
            onEdit={setCoursePreview}
            onDelete={c => onAddCourse({ ...c, _delete: true })}
            onPreview={c => setCoursePreview(withScorecard(c))}
            confirm={confirm}
            header={(
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: FS.small, fontWeight: 700, color: BC.gold }}>COURSE FOR RD {editRound}</span>
                <button onClick={() => setCoursePicker(false)} style={{ background: "transparent", border: "none", color: BC.t3, fontSize: FS.title, cursor: "pointer", lineHeight: 1, padding: 0 }}>✕</button>
              </div>
            )}
          />
        </Popup>
      )}

      {/* Course editor — opened from a library row's Edit, or from an API
          result to review it before it is saved. Rendered outside the picker
          so it survives the picker closing underneath it. */}
      {coursePreview && (() => {
            const draft = coursePreview;
            const setDraft = fn => setCoursePreview(prev => fn(prev));
            const tbs = draft.tee_boxes || [];
            // Existing (saved) course vs a fresh API search result.
            const isExisting = String(draft.id || "").startsWith("bc_course_");
            // A result off the API has nothing in the library to compare
            // against, so Add Course is always lit — there is a whole course
            // to save. A course opened from the library is lit only once the
            // sheet says something its document does not: the scorecard and
            // the tee list come out of <input>s as strings, so both sides go
            // through the same normalizer. See lib/formDirty.
            const courseDirty = !isExisting
              || courseFormSig(draft) !== courseFormSig(courses.find(c => c.id === draft.id));
            // Re-fetch tee data from the golf API by course name (+ state). Use
            // for recovery when tees were deleted/edited by mistake. Replaces the
            // whole tee list with the API's; the director reviews and Saves.
            const refetchTeesFromApi = async () => {
              if (!draft.name?.trim()) { notify("Add a course name first", "error"); return; }
              setRefetchingTees(true);
              try {
                const results = await fetchCourseResults(draft.name, draft.state || "");
                const withTees = results.filter(r => (r.tee_boxes || []).length);
                const nameLc = draft.name.trim().toLowerCase();
                const match = withTees.find(r => r.name.toLowerCase() === nameLc)
                  || withTees.find(r => r.name.toLowerCase().includes(nameLc.split(" ")[0]))
                  || withTees[0];
                if (!match) { notify("No tee data found from the golf API for this course", "error"); return; }
                setDraft(p => ({
                  ...p,
                  tee_boxes: match.tee_boxes,
                  hole_pars: (match.hole_pars?.length ? match.hole_pars : p.hole_pars),
                  hole_handicaps: (match.hole_handicaps?.length ? match.hole_handicaps : p.hole_handicaps),
                  _incompleteData: false,
                }));
                notify(`Loaded ${match.tee_boxes.length} tee${match.tee_boxes.length !== 1 ? "s" : ""} from ${match._source || "API"} — review & Save`, "success");
              } catch { notify("Re-fetch failed", "error"); }
              finally { setRefetchingTees(false); }
            };
            // ── Every typed field in this editor is at the no-zoom size ──
            // FS.lead is 16px, and mobile Safari zooms the page in on a focused
            // field under it and does not zoom back out. This editor was the
            // worst offender in the app: the tee rows were at 10px and the
            // scorecard's par and stroke-index boxes at EIGHT, so tapping any
            // of them left a director on a viewport they had to pinch out of —
            // over a popup, which is the one place that is hardest to recover
            // from. Condensed with padding, per the rule beside the FS scale in
            // theme.js. The columns were measured after: nothing clips.
            const ti = { background: BC.bg, border: `1px solid ${BC.amber}${ALPHA.hair}`, borderRadius: 4, color: BC.t1, fontSize: FS.lead, textAlign: "center", width: "100%", padding: "2px 1px", boxSizing: "border-box" };
            const tiL = { ...ti, textAlign: "left", padding: "2px 4px" };
            // The scorecard's own boxes: same floor, no chrome. They sit inside
            // a tinted row that already reads as a field, so a border on each
            // of nine would be nine borders in 320 pixels.
            const holeInput = (over = {}) => ({
              background: "transparent", border: "none", fontSize: FS.lead,
              textAlign: "center", width: "100%", padding: "2px 0",
              outline: "none", boxSizing: "border-box", fontFamily: FONT, ...over,
            });
            // The reference cells around them — the hole numbers, the yardages,
            // the totals. Deliberately a rung DOWN from the inputs rather than
            // level with them: nothing here is typed, so nothing here needs the
            // 16px floor, and the size difference is what makes the two
            // editable rows findable in a block of eight-point numbers.
            const holeCell = { fontSize: FS.small };
            // Wide enough for the row labels at the new size. The label column
            // was 28px, which fit "Hole" at eight points and nothing at twelve.
            const holeGrid = (count) => `38px repeat(${count}, 1fr) 34px`;
            // `portal` below is load-bearing, not decoration. This editor
            // opens from a row inside the course picker, and the picker IS
            // portaled to <body>. Rendered inline, the editor sits inside the
            // app tree instead, under an ancestor that caps its stacking
            // context — so its higher z-index counted only against its
            // siblings, and the picker's backdrop painted straight over it.
            // With both on <body> the ladder in Popup.jsx actually applies:
            // picker 450 < editor 500 (content) < ConfirmModal 900 (modal).
            //
            // `viewportFit align="start"` is load-bearing too, and it was the
            // one thing this editor was missing that every other typed-into
            // popup in the app already had — the player sheet above, GhinLink,
            // SideBets, Ledger, Budget, EditionSwitcher, TripInfo. Without it
            // the overlay is sized to the LAYOUT viewport, which no mobile
            // browser shrinks for the keyboard, and the card is centred in it.
            // So tapping into the name field moved the card: the shell resizes
            // under the keys and a centred card re-centres, jumping it a
            // hundred-odd pixels while a thumb is still on its way back down.
            // What the director sees is the sheet closing on them a second or
            // two after they put the cursor in — their tap landed on the
            // backdrop the card used to be over, and a backdrop tap discards a
            // draft course. Pinned to the visible rect and aligned to its top,
            // the card does not move when the keyboard arrives, and the whole
            // of it stays above the keys instead of half of it hiding behind
            // them.
            //
            // It brings the card's own scrolling with it: a viewportFit Popup
            // hands scrolling to the content (see Popup.jsx), so the frame is
            // header / scroller / actions, exactly as the player sheet is.
            return (
              <Popup onClose={() => setCoursePreview(null)} maxWidth={420} padding={0} portal viewportFit align="start"
                innerStyle={{ background: BC.card, borderRadius: 16, border: `1px solid ${BC.amber}${ALPHA.line}`, display: "flex", flexDirection: "column" }}>

                  {/* Header */}
                  <div style={{ flexShrink: 0, padding: "14px 16px 10px", borderBottom: `1px solid ${BC.bdr}`, background: BC.card }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ flex: 1, marginRight: 8 }}>
                        <input value={draft.name} onChange={e => setDraft(p => ({...p, name: e.target.value}))}
                          style={{ background: "transparent", border: "none", borderBottom: `1px solid ${BC.amber}${ALPHA.line}`, color: BC.t1, fontSize: FS.lead, fontWeight: 800, width: "100%", padding: "2px 0", outline: "none" }} />
                        <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                          <input value={draft.city||""} onChange={e => setDraft(p => ({...p, city: e.target.value}))} placeholder="City"
                            style={{ ...tiL, flex: 1 }} />
                          <select value={draft.state||""} onChange={e => setDraft(p => ({...p, state: e.target.value}))}
                            style={{ ...ti, width: 58 }}>
                            <option value="">—</option>
                            {US_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                      </div>
                      <button onClick={() => setCoursePreview(null)} style={{ background: "transparent", border: "none", color: BC.t3, fontSize: FS.title, cursor: "pointer", lineHeight: 1 }}>✕</button>
                    </div>
                    {draft._incompleteData && (
                      <div style={{ marginTop: 8, padding: "7px 10px", background: `${BC.danger}${ALPHA.wash}`, border: `1px solid ${BC.danger}${ALPHA.hair}`, borderRadius: 8, fontSize: FS.label, color: BC.danger }}>
                        ⚠ Incomplete data — slope, rating, or tee boxes may be missing. Edit manually below.
                      </div>
                    )}
                  </div>

                  <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "12px 16px" }}>
                    {/* Tee Boxes */}
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6, gap: 6 }}>
                        <div style={{ fontSize: FS.label, color: BC.t3, fontWeight: 700, textTransform: "uppercase" }}>Tee Boxes</div>
                        <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                          {/* Recover tee data from the golf API — e.g. after a tee
                              was deleted by mistake. Replaces the tee list below. */}
                          <button onClick={refetchTeesFromApi} disabled={refetchingTees} title="Re-fetch tees from the golf API by course name"
                            style={{ fontSize: FS.label, padding: "2px 7px", borderRadius: 4, background: "transparent", border: `1px solid ${BC.hcpBlue}${ALPHA.line}`, color: BC.hcpBlue, cursor: refetchingTees ? "default" : "pointer", fontWeight: 700, opacity: refetchingTees ? 0.5 : 1 }}>
                            {refetchingTees ? "Fetching…" : "⟳ Re-fetch tees"}
                          </button>
                          <button onClick={() => setDraft(p => ({ ...p, tee_boxes: [...(p.tee_boxes||[]), { name: "", color: TEE_UNSET, rating: 72.0, slope: 113, par: 72, yardage: 0 }] }))}
                            style={{ fontSize: FS.label, padding: "2px 7px", borderRadius: 4, background: "transparent", border: `1px solid ${BC.amber}${ALPHA.line}`, color: BC.amberInk, cursor: "pointer", fontWeight: 700 }}>+ Tee</button>
                        </div>
                      </div>
                      {tbs.length === 0 && <div style={{ fontSize: FS.label, color: BC.warn, marginBottom: 8, fontStyle: "italic" }}>⚠ No tees from API — add manually</div>}
                      {/* ── A tee is two rows, not one ───────────────────
                          Five fields across a 390px phone worked at ten points
                          and does not at sixteen: the four numbers each need
                          every pixel they have (measured — rating, slope, par
                          and yards all sit at exact capacity), which left the
                          name 104px for a word like "Championship" that wants
                          132. Something had to give and it was never going to
                          be the numbers, because they are the ones that decide
                          a course handicap.

                          So the name takes its own line at full width, and the
                          four numbers sit under it with their labels attached.
                          Labels per field rather than a header row over the
                          block, because a header only reads as a header while
                          its columns line up, and these no longer do. */}
                      {tbs.map((tb, i) => {
                        const set = (k) => (e) => setDraft(p => { const t=[...p.tee_boxes]; t[i]={...t[i],[k]:e.target.value}; return {...p,tee_boxes:t}; });
                        const numCell = (k, lbl) => (
                          <div key={k} style={{ minWidth: 0 }}>
                            <div style={{ fontSize: FS.micro, color: BC.t3, fontWeight: 600, textAlign: "center", marginBottom: 1 }}>{lbl}</div>
                            <input value={tb[k]} onChange={set(k)} inputMode="decimal" style={ti} />
                          </div>
                        );
                        return (
                          <div key={i} style={{
                            marginBottom: 8, paddingBottom: 8,
                            borderBottom: i < tbs.length - 1 ? `1px solid ${BC.bdr}` : "none",
                          }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                              <TeeSwatch tee={tb} index={i} size={18} />
                              <input value={tb.name} onChange={set("name")} style={{ ...tiL, flex: 1, minWidth: 0 }} placeholder="Name" />
                              <button onClick={() => setDraft(p => ({...p, tee_boxes: p.tee_boxes.filter((_,j) => j!==i)}))}
                                title="Remove this tee"
                                style={{ background:"transparent", border:"none", color:BC.t3, fontSize:FS.small, cursor:"pointer", padding:"0 2px", flexShrink: 0 }}>✕</button>
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4, paddingLeft: 24 }}>
                              {numCell("rating", "Rating")}
                              {numCell("slope", "Slope")}
                              {numCell("par", "Par")}
                              {numCell("yardage", "Yards")}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Scorecard */}
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ fontSize: FS.label, color: BC.t3, fontWeight: 700, textTransform: "uppercase", marginBottom: 6 }}>Scorecard</div>
                      {[["Front", 0, 9], ["Back", 9, 9]].map(([lbl, start, count]) => {
                        const pars = (draft.hole_pars || Array(18).fill(4)).slice(start, start+count);
                        const hcps = (draft.hole_handicaps || Array(18).fill(0)).slice(start, start+count);
                        const activeTee = (draft.tee_boxes || [])[0];
                        const hy = (activeTee?.hole_yards || []).slice(start, start+count);
                        const hasYds = hy.some(y => y > 0);
                        return (
                          <div key={lbl} style={{ marginBottom: 6 }}>
                            <div style={{ display: "grid", gridTemplateColumns: holeGrid(count), gap: 1, ...holeCell }}>
                              <div style={{ color: BC.t3, fontWeight: 600, padding: "2px 0" }}>Hole</div>
                              {Array.from({length:count},(_,i) => <div key={i} style={{ textAlign:"center", color:BC.t2, fontWeight:700, padding:"2px 0" }}>{start+i+1}</div>)}
                              <div style={{ textAlign:"center", color:BC.t3, padding:"2px 0" }}>Tot</div>
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: holeGrid(count), gap: 1, ...holeCell, background: BC.inp, borderRadius: 3, marginBottom: 1, alignItems: "center" }}>
                              <div style={{ color: BC.t3, fontWeight: 600, padding: "3px 2px" }}>Par</div>
                              {Array.from({length:count},(_,i) => (
                                <input key={i} inputMode="numeric" value={pars[i]??""} onChange={e => setDraft(p => { const hp=[...(p.hole_pars||Array(18).fill(4))]; hp[start+i]=e.target.value; return {...p,hole_pars:hp}; })}
                                  style={holeInput({ color: BC.t1, fontWeight: 700 })} />
                              ))}
                              <div style={{ textAlign:"center", color:BC.amberInk, fontWeight:800, padding:"3px 0" }}>{pars.reduce((a,b)=>a+(parseInt(b)||0),0)}</div>
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: holeGrid(count), gap: 1, ...holeCell, marginBottom: 1, alignItems: "center" }}>
                              <div style={{ color: BC.t3, fontWeight: 600, padding: "2px 2px" }}>HCP</div>
                              {Array.from({length:count},(_,i) => (
                                <input key={i} inputMode="numeric" value={hcps[i]??""} onChange={e => setDraft(p => { const hh=[...(p.hole_handicaps||Array(18).fill(0))]; hh[start+i]=e.target.value; return {...p,hole_handicaps:hh}; })}
                                  style={holeInput({ color: BC.t3 })} />
                              ))}
                              <div />
                            </div>
                            {hasYds && (
                              <div style={{ display: "grid", gridTemplateColumns: holeGrid(count), gap: 1, ...holeCell }}>
                                <div style={{ color: BC.t3, fontWeight: 600, padding: "2px 2px" }}>Yds</div>
                                {hy.map((y, i) => <div key={i} style={{ textAlign:"center", color:BC.t3, padding:"2px 0" }}>{y||"–"}</div>)}
                                <div style={{ textAlign:"center", color:BC.t3, padding:"2px 0" }}>{hy.reduce((a,b)=>a+(parseInt(b)||0),0)||""}</div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                  </div>

                  {/* Actions — pinned to the foot of the frame, like the player
                      sheet's. Inside the scroller they sat below eighteen holes
                      of scorecard, so Save was something you had to go and find. */}
                  <div style={{ flexShrink: 0, display: "flex", gap: 8, padding: "10px 16px", borderTop: `1px solid ${BC.bdr}` }}>
                      <button onClick={() => setCoursePreview(null)} style={{ flex: 1, padding: "10px 0", borderRadius: 8, background: "transparent", border: `1px solid ${BC.bdr}`, color: BC.t3, fontSize: FS.small, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
                      <button onClick={async () => {
                        const firstTee = draft.tee_boxes?.[0];
                        const cid = `bc_course_${Date.now()}`;
                        const rawCourse = {
                          ...draft,
                          id: draft.id?.startsWith("rapid_") || draft.id?.startsWith("gc_") ? cid : (draft.id || cid),
                          tournament_id: TOURNAMENT_ID,
                          par: parseInt(firstTee?.par) || draft.par || 72,
                          slope: parseInt(firstTee?.slope) || draft.slope || 113,
                          rating: parseFloat(firstTee?.rating) || draft.rating || 72.0,
                          hole_pars: (draft.hole_pars||[]).map(v => parseInt(v)||4),
                          hole_handicaps: (draft.hole_handicaps||[]).map(v => parseInt(v)||0),
                          tee_boxes: (draft.tee_boxes||[]).map(tb => ({...tb, rating:parseFloat(tb.rating)||72.0, slope:parseInt(tb.slope)||113, par:parseInt(tb.par)||72, yardage:parseInt(tb.yardage)||0})),
                        };
                        // Strip all undefined fields — Firestore rejects them
                        const finalCourse = Object.fromEntries(Object.entries(rawCourse).filter(([, v]) => v !== undefined));
                        await onAddCourse(finalCourse);
                        // A course added while picking one for a round was
                        // added FOR that round — putting it there is the whole
                        // reason the search was open, and leaving the director
                        // to then find it in the list and tap it again is a
                        // step with no decision in it.
                        if (!isExisting && coursePicker) {
                          await assignCourseToRound(editRound, finalCourse.id);
                          setCoursePicker(false);
                        }
                        setCoursePreview(null);
                        doCourseSearch("");
                        notify(`${finalCourse.name} ${isExisting ? "updated" : "added"}!`, "success");
                      }} style={{ flex: 2, padding: "10px 0", borderRadius: 8, background: courseDirty ? `linear-gradient(135deg, ${BC.amber}, ${BC.amberDim})` : BC.inp, border: `1px solid ${courseDirty ? "transparent" : BC.bdr}`, color: courseDirty ? ON_AMBER : BC.t3, fontSize: FS.body, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>{isExisting ? "✓ Save Changes" : "✓ Add Course"}</button>
                  </div>
              </Popup>
            );
          })()}

      {/* ── $ ──
          One screen, two halves of the same question. BUDGET is what the trip
          costs — the house, the greens fees, the carts — and ACCOUNTING is
          what each man owes against it and what he has paid so far.
          Deliberately sub-tabs of one tab rather than two tabs: the join
          between them is the only interesting number either one has (does the
          trip cost cover the budget?), and splitting them would put that
          comparison nowhere.

          Neither of those two has anything to do with the golf: they are money
          owed to the DIRECTOR, who fronted the whole thing months ago. See
          lib/budget and lib/ledger.

          WINNINGS is the third sub-tab and the other direction entirely —
          money the field owes each other out of the side games, added up per
          player so the payout is one figure a man rather than four tabs to
          read off a phone. It is the same arithmetic the Betting tab shows,
          never a second copy of it (lib/winnings), and it is never netted
          against the two above. */}
      {tab === "money" && (
        <div>
          <SegmentedToggle
            options={[["budget", "Budget"], ["accounting", "Accounting"], ["winnings", "Results"]]}
            value={moneyTab}
            onChange={setMoneyTab}
            style={{ marginBottom: 12 }}
          />
          {/* The third half of the money, and it is nobody's half: skins, CTP,
              low net and the money hole are settled between PLAYERS. It is
              here because this is the money tab and there is nowhere else in
              Admin that is, and it is a sub-tab rather than a card on one of
              the other two so that nothing about it can read as netting
              against the trip — a man can be square on his dues and up $140
              on the side games. Read-only; see components/Winnings. */}
          {moneyTab === "winnings" ? (
            <WinningsAdmin
              /* The borrowed ball is a card, not a person, and it cannot be
                 paid out. Same cut every other roster-facing screen makes. */
              tPlayers={realPlayers(tPlayers)}
              tRounds={tRounds}
              rounds={tournamentRounds}
              courses={courses}
              /* The raw maps, like everything else on this console — the
                 director can unseal a round in two taps, so withholding a
                 sealed round's skins from him buys nothing. See the audit in
                 sealedRound.screens.test.jsx. */
              holeData={holeData}
              ctpData={ctpData || {}}
              buyIns={buyIns}
              skinsPot={skinsPot}
              roundLocks={roundLocks}
              /* The DOCUMENTS, not this form's working copy: the board scores
                 off what every other surface scores off, so an override being
                 typed into the Formats tab cannot move a payout before it is
                 saved. */
              hcpOverrides={hcpOverridesFromDb}
              teeAssignments={teeAssignmentsFromDb}
              teams={teams}
              /* Heads the copied text, so what lands in the group text says
                 which tournament it is off — a screenshot has the app around
                 it and a pasted list has nothing. */
              tournamentName={tournamentName}
              notify={notify}
            />
          ) : moneyTab === "budget" ? (
            <BudgetAdmin
              lines={budgetLines || []}
              playerCount={realPlayers(tPlayers).length}
              /* What the field is actually being billed IN TOTAL, taken from
                 the ledger's own arithmetic so per-player overrides are
                 counted properly — a comped man contributes nothing rather
                 than an average. */
              charged={ledgerTotals(ledgerRows({
                players: realPlayers(tPlayers),
                payments: payments || [],
                defaultAmount: duesAmount || 0,
              })).billed}
              duesAmount={duesAmount || 0}
              onSaveLine={onSaveBudgetLine}
              onDeleteLine={onDeleteBudgetLine}
              notify={notify}
            />
          ) : (
            <LedgerAdmin
              tPlayers={realPlayers(tPlayers)}
              teams={teams}
              payments={payments || []}
              duesAmount={duesAmount || 0}
              onSaveDues={onSaveDues}
              onLogPayment={onLogPayment}
              onDeletePayment={onDeletePayment}
              onSetPlayerDues={onSetPlayerDues}
              notify={notify}
            />
          )}
        </div>
      )}

      {tab === "tournament" && (
        <div>
          {/* Active edition — switch year or create a new edition.
              HIDDEN for somebody administering a demo on a membership alone:
              bc_editions is the list of tournaments, not a thing inside one, so
              the rules keep it director-only and creating, deleting or
              unlocking a year from inside the demo would reach straight out of
              it. Hidden rather than shown-and-refused, for the same reason the
              app never draws an Admin tab whose writes would bounce. */}
          {!isDemoAdmin && (<>
          <div style={{ ...TournHeadStyle, marginBottom: 6 }}>Active Edition</div>
          <button onClick={() => setShowEditions(true)} style={{
            width: "100%", marginBottom: 10, padding: "9px 12px", borderRadius: 10,
            background: BC.card, border: `1px solid ${BC.bdr}`, color: BC.t1,
            fontSize: FS.small, fontWeight: 700, letterSpacing: 0.3, cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "space-between",
            fontFamily: FONT,
          }}>
            <span>Edition · <span style={{ color: BC.amberInk }}>{TOURNAMENT_ID}</span></span>
            <span style={{ fontSize: FS.label, color: BC.t3 }}>Switch / new ›</span>
          </button>
          </>)}

          {/* Tournament identity — name, location, dates, length.
              One card and one Save for all of it: they're the same sentence on
              every screen that shows them ("The Bourbon Cup · 2025 · Grand
              Rapids, MI"), and a director renaming the tournament for a venue
              would otherwise have to remember two separate saves. An empty
              name or location falls back to its constant rather than saving
              blank, so the header can't end up with a hole in it.

              ── The dates are the SOURCE OF TRUTH ─────────────────────
              Not derived from the rounds, which is how they started. A
              director knows the weekend in February and the draw in July, so
              deriving made the app unable to answer "when is it" for exactly
              the months everybody asks. Everything downstream reads from this
              pair: the round date picker below offers the days between them,
              and Trip Info's banner is them. See lib/tripInfo. */}
          <div style={TournCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <div style={TournHeadStyle}>Tournament</div>
              {/* It SAYS whether it saved, same as the house below it. This
                  card used to fire and forget: `db.upsert` swallows a
                  rejection and returns null, and the handler applied the typed
                  values to local state either way — so a refused write left
                  the form showing exactly what the director had typed, with no
                  toast, and the change was gone on the next reload. "It
                  doesn't seem to be saving" is what that looks like from the
                  outside, and it looks the same when the save worked. */}
              <button
                onClick={async () => {
                  const err = tripDatesError({ start: editStartDate, end: editEndDate });
                  if (err) { notify?.(err, "error"); return; }
                  const ok = await onSaveTournament({
                    name: editTournamentName.trim() || TOURNAMENT_TITLE,
                    location: editTournamentLocation.trim() || TOURNAMENT_LOCATION,
                    // Clamped rather than refused. A blank box or a slipped
                    // keystroke should not be able to fail a save that also
                    // carries the name and the venue, so it lands on the nearest
                    // legal number and the row below says what that is.
                    rounds: clampRoundCount(editRoundCount),
                    startDate: editStartDate,
                    endDate: editEndDate,
                  });
                  notify?.(ok ? "The tournament is saved" : "Could not save that — try again", ok ? "success" : "error");
                }}
                style={TournSaveStyle(tournamentDirty)}
              >Save</button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {[
                { key: "name", val: editTournamentName, set: setEditTournamentName, ph: TOURNAMENT_TITLE, lbl: "Name" },
                { key: "location", val: editTournamentLocation, set: setEditTournamentLocation, ph: TOURNAMENT_LOCATION, lbl: "Location" },
              ].map(f => (
                <div key={f.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={TournLabelStyle}>{f.lbl}</span>
                  <input
                    value={f.val}
                    onChange={e => f.set(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    placeholder={f.ph}
                    style={TournFieldStyle}
                  />
                </div>
              ))}
              {/* First and last day of the trip. ONE control, not two boxes
                  with "to" between them: it is one fact, and two native date
                  inputs opened two calendars neither of which could see the
                  other's answer. See DateRangePicker. */}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={TournLabelStyle}>Dates</span>
                <DateRangeField
                  start={editStartDate}
                  end={editEndDate}
                  onChange={({ start, end }) => { setEditStartDate(start); setEditEndDate(end); }}
                />
              </div>
              {/* ── How long the tournament is ──────────────────────────
                  It used to be four everywhere it was asked, in four
                  different files. It belongs here: how many rounds a trip is
                  is something the director knows before anybody packs a bag,
                  not something the app should infer from what has been
                  entered so far.

                  The list it drives can only ever GROW past this number, never
                  shrink below a round somebody has played — see lib/rounds. */}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={TournLabelStyle}>Rounds</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_ROUND_COUNT}
                  value={editRoundCount}
                  onChange={e => setEditRoundCount(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                  style={{ ...TournFieldStyle, flex: "0 0 58px", width: 58 }}
                />
                {/* Only the floor. "Sets the round pills on every tab" used to
                    print beside it — a description of what a box labelled
                    Rounds does. This one reports state the box cannot: why
                    the number will not go lower than it does. */}
                {heldRounds.length > 0 && (
                  <span style={{ fontSize: FS.label, color: BC.t3, lineHeight: 1.35, minWidth: 0 }}>
                    {`Round ${heldRounds.join(", ")} ${heldRounds.length === 1 ? "has" : "have"} been played, so the schedule keeps ${heldRounds.length === 1 ? "it" : "them"}.`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ── The house ──
              The one fact Trip Info stores of its own. Its dates come from the
              card above and its courses off each round, which is why there is
              nothing else to fill in here. Its own settings document rather
              than a couple more fields above, and deliberately: cloneEdition
              copies the tournament document, and last year's rental link on
              this year's Trip Info would send the field to the wrong house.

              The link is checked before it saves, not after: a director who
              pastes something that will not open should hear about it here,
              standing in front of the box, rather than from a player tapping a
              dead button in June.

              The address is its own box rather than something read out of the
              listing. A VRBO page does not show the street until it has been
              booked, a director who books direct has no listing at all, and
              the address is the half a man standing on a dark road at 9pm
              needs. Trip Info turns it into a maps link; nothing here has to
              be a URL. */}
          <div style={TournCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <div style={TournHeadStyle}>The House</div>
              <button
                onClick={async () => {
                  const url = editHouseUrl.trim();
                  if (url && !safeHouseUrl(url)) {
                    notify?.("That link doesn't look like a web address", "error");
                    return;
                  }
                  const ok = await onSaveTrip({
                    houseName: editHouseName, houseUrl: url, houseAddress: editHouseAddress,
                  });
                  notify?.(ok ? "The house is saved" : "Could not save that — try again", ok ? "success" : "error");
                }}
                style={TournSaveStyle(houseDirty)}
              >Save</button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {[
                { key: "name", val: editHouseName, set: setEditHouseName, ph: "The lake house", lbl: "Name" },
                { key: "link", val: editHouseUrl, set: setEditHouseUrl, ph: "vrbo.com/1234567", lbl: "Link" },
                { key: "address", val: editHouseAddress, set: setEditHouseAddress, ph: "1234 Otsego Lake Dr, Gaylord, MI", lbl: "Address" },
              ].map(f => (
                <div key={f.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={TournLabelStyle}>{f.lbl}</span>
                  <input
                    value={f.val}
                    onChange={e => f.set(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    placeholder={f.ph}
                    inputMode={f.key === "link" ? "url" : "text"}
                    autoCapitalize={f.key === "link" ? "none" : undefined}
                    autoCorrect={f.key === "link" ? "off" : undefined}
                    maxLength={f.key === "address" ? MAX_HOUSE_ADDRESS : undefined}
                    style={TournFieldStyle}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* ── Courses ──────────────────────────────────────────────
              The same library the round picker opens, given a door of its
              own. Courses outlive the draw — a stroke index typed wrong is
              noticed in February, and the only way at it used to be Admin →
              Formats, pick a round, open the picker for a round you were not
              setting up. Here they are what they actually are: a thing the
              tournament has, beside the house and the dates.

              One component, two modes, no second copy of the list — see
              CourseLibrary. Search (saved and the golf APIs), the R chips,
              remove; a row opens the full editor, which is the same sheet
              either door reaches, so tees and the scorecard are edited in one
              place however you got there. */}
          <div style={{ ...TournHeadStyle, marginBottom: 6 }}>Courses</div>
          <div style={TournCardStyle}>
            <CourseLibrary
              mode="library"
              rounds={tournamentRounds}
              courses={courses}
              tRounds={tRounds}
              libraryCourses={libraryCourses}
              search={courseSearch}
              onSearch={doCourseSearch}
              stateFilter={courseStateFilter}
              onStateFilter={s => { setCourseStateFilter(s); if (courseSearch.trim().length >= 2) doCourseSearch(courseSearch, s); }}
              searchLoading={searchLoading}
              searchResults={searchResults}
              onRowTap={setCoursePreview}
              onAssign={assignCourseToRound}
              onEdit={setCoursePreview}
              onDelete={c => onAddCourse({ ...c, _delete: true })}
              onPreview={c => setCoursePreview(withScorecard(c))}
              confirm={confirm}
            />
          </div>


          {/* Access — the password that stands between "signed in with
              Google" and "can change the tournament". Both codes are shown
              outright: only a director reaches this tab and only a director
              may read the document, so a Show button withheld them from the
              one person entitled to them.

              Saving an empty field takes a code off, and that is the one
              thing the card no longer says in words — the confirm dialog
              does, before anything is written.

              HIDDEN for a demo administrator, and this is the one that would
              matter most: the password is project-wide, so reading it here
              would hand every store reviewer the key to the real cup. The
              rules refuse both the read and the write — `bc_secrets` is
              director-only — so a shown card would report an error it could
              not explain. */}
          {!isDemoAdmin && (
          <div style={TournCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <div style={TournHeadStyle}>Access</div>
              <button
                onClick={async () => {
                  const next = editAccessCode.trim();
                  const ok = await confirm({
                    title: next ? "Change the invite code?" : "Remove the invite code?",
                    // The half a director gets wrong. Setting a code is
                    // what the button says; that rotating it evicts nobody
                    // is the part no control on the panel shows.
                    message: next
                      ? `New sign-ins will need "${next}".\n\nNobody already through the door is affected — this does not sign anybody out.`
                      : "Anybody who signs in with Google or Apple will be able to claim a name and post scores.",
                    destructive: !next,
                  });
                  if (!ok) return;
                  const res = await setAccessCode(next);
                  if (!res.ok) { notify(res.error, "error"); return; }
                  setEditAccessCode("");
                  setSavedAccessCode(next || null);
                  setAccessCodeError("");
                  notify(next ? "Invite code changed" : "Invite code removed", "success");
                }}
                style={TournSaveStyle(accessCodeDirty)}
              >Save</button>
            </div>

            {/* The current one, read on mount and simply shown, with the box
                that replaces it beside it. Only a director gets this far and
                only a director may read the document, so there is nobody left
                for a Show button to withhold it from.

                One row rather than two: the old and the new are one question
                asked twice, and stacking them put a full-width box under a
                value it is meant to be compared against. The box keeps the
                narrower placeholder because the row already says Current —
                "New" beside it is unambiguous and fits a phone. */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
              <span style={TournLabelStyle}>Current</span>
              <span style={{ flex: "1 1 0", minWidth: 0, fontSize: accessCodeError ? FS.label : FS.body, fontWeight: accessCodeError ? 600 : 800, lineHeight: 1.35, color: accessCodeError ? BC.danger : (savedAccessCode ? BC.amberInk : BC.t3), wordBreak: "break-all" }}>
                {accessCodeError || (accessCodeLoaded ? (savedAccessCode || "None") : "\u2026")}
              </span>
              <input
                value={editAccessCode}
                onChange={e => setEditAccessCode(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                placeholder="New"
                autoCapitalize="none" autoCorrect="off" spellCheck={false}
                // FS.lead, not FS.body: iOS Safari zooms the page when a
                // focused input is under 16px and does not zoom back out on
                // blur, leaving the director stranded at 2x on a form they
                // have to finish. See the note on the scale in theme.js.
                style={{ ...TournFieldStyle, flex: "1 1 0" }}
              />
            </div>

            {/* ── The store reviewers' code ──
                A second code that is NOT a second password. It mints a
                membership the rules confine to demo tournaments, so the one
                written into App Store Connect and Play Console — quoted back
                on every future update review, and therefore unrotatable —
                cannot reach the cup. See demoAccessCode in firestore.rules.

                In the same card as the password on purpose: two codes on two
                panels is how one gets forgotten when somebody rotates the
                other, and forgetting THIS one surfaces weeks later as a
                review that cannot get in. */}
            <div style={{ borderTop: `1px solid ${BC.bdr}`, marginTop: 14, paddingTop: 12 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                <div style={{ ...TournLabelStyle, fontWeight: 800 }}>Reviewer code</div>
                <button
                  onClick={async () => {
                    const next = editDemoCode.trim();
                    const ok = await confirm({
                      title: next ? "Change the reviewer code?" : "Remove the reviewer code?",
                      message: next
                        ? `App Store and Play reviewers will use "${next}".\n\nIt only opens demo tournaments — never the cup — so it is safe to write into a store form. Update both forms after saving, or the next review is refused at the password screen.`
                        : "Store reviewers will have no way past the password screen, and a review will be refused.",
                      destructive: !next,
                    });
                    if (!ok) return;
                    const res = await setDemoAccessCode(next);
                    if (!res.ok) { notify(res.error, "error"); return; }
                    setEditDemoCode("");
                    setSavedDemoCode(next || null);
                    notify(next ? "Reviewer code changed" : "Reviewer code removed", "success");
                  }}
                  style={TournSaveStyle(demoCodeDirty)}
                >Save</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 28 }}>
                <span style={TournLabelStyle}>Current</span>
                <span style={{ flex: "1 1 0", minWidth: 0, fontSize: FS.body, fontWeight: 800, color: savedDemoCode ? BC.amberInk : BC.t3, wordBreak: "break-all" }}>
                  {accessCodeLoaded ? (savedDemoCode || "None") : "\u2026"}
                </span>
                <input
                  value={editDemoCode}
                  onChange={e => setEditDemoCode(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                  placeholder="New"
                  autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  style={{ ...TournFieldStyle, flex: "1 1 0" }}
                />
              </div>
            </div>
          </div>
          )}

          {/* Teams — name, imported logo, brand color */}
          <div style={{ ...TournHeadStyle, marginBottom: 6 }}>Teams</div>
          {[teams.A, teams.B].map(team => {
            const previewLogo = brandLogoEdit[team.id] || team.logo;
            const dirty = teamDirty(team.id);
            return (
              <div key={team.id} style={{ ...TournCardStyle, padding: "10px 10px" }}>
                {/* Name row — the card's header, with its Save on the right */}
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <div style={{ width: 30, height: 30, borderRadius: 8, background: brandSwatch(team.id) + "22", border: `1px solid ${brandSwatch(team.id)}${ALPHA.line}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
                    {previewLogo
                      ? <img src={previewLogo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                      : <span style={{ fontSize: FS.body, fontWeight: 800, color: brandSwatch(team.id) }}>{team.id}</span>}
                  </div>
                  <input
                    value={editTeamNames[team.id]}
                    onChange={e => setEditTeamNames(n => ({ ...n, [team.id]: e.target.value }))}
                    onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                    placeholder={`Team ${team.id}`}
                    style={{ ...TournFieldStyle, border: `1px solid ${brandSwatch(team.id)}${ALPHA.line}`, fontWeight: 700, letterSpacing: 0.3 }}
                  />
                  <button
                    onClick={() => saveTeam(team.id)}
                    disabled={!dirty}
                    style={TournSaveStyle(dirty)}
                  >Save</button>
                </div>

                {/* Logo import + color row */}
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 22, height: 22, borderRadius: "50%", background: brandSwatch(team.id), border: `2px solid ${BC.bdr}`, flexShrink: 0 }} />
                  <input
                    value={brandEdit[team.id]}
                    onChange={e => setBrandEdit(b => ({ ...b, [team.id]: e.target.value }))}
                    placeholder="#rrggbb"
                    style={{ ...TournFieldStyle, flex: "0 0 118px", width: 118, fontSize: FS.lead, padding: "5px 8px" }}
                  />
                  <label style={{ marginLeft: "auto", fontSize: FS.label, fontWeight: 700, color: BC.t2, background: BC.inp, border: `1px solid ${BC.bdr}`, borderRadius: 6, padding: "6px 10px", cursor: "pointer", whiteSpace: "nowrap", fontFamily: FONT }}>
                    {brandBusy === team.id ? "Reading…" : "Import logo"}
                    <input type="file" accept="image/*" style={{ display: "none" }} onChange={e => { pickLogo(team.id, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                </div>
              </div>
            );
          })}

          {/* ── Export: the backup plan ──────────────────────────────
              Last card on the tab, and last on purpose. Everything above it
              sets the tournament up; this one takes a copy of it out, and it
              is the only thing here that writes nothing.

              A button a round plus one for all of them, each a CSV laid out
              like the ALL SCORES tab of the Google Sheets workbook the cup ran
              off before this app — so a file pastes into a spreadsheet and is
              recognisable on arrival. See lib/scoresExport for why the layout
              is copied rather than designed.

              Shown to a demo administrator as well. It reads the edition they
              are already in and writes nothing anywhere, so there is no rule
              to refuse it and nothing it could reach. */}
          <div style={{ ...TournHeadStyle, marginBottom: 6 }}>Export</div>
          <div style={TournCardStyle}>
            <div style={{ fontSize: FS.small, color: BC.t2, lineHeight: 1.45, marginBottom: 10 }}>
              Everybody&rsquo;s scorecards as a CSV, gross and net, laid out like the
              old scoring spreadsheet.
            </div>
            {/* One per round, then the lot. They wrap on a phone rather than
                squeezing to five columns nobody can hit with a thumb. */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {tournamentRounds.map(r => (
                <button
                  key={r}
                  onClick={() => exportScores(r)}
                  disabled={exporting != null}
                  style={{
                    flex: "1 1 74px", padding: "9px 10px", borderRadius: 8,
                    background: BC.inp, border: `1px solid ${BC.bdr}`, color: BC.t1,
                    fontSize: FS.small, fontWeight: 700, letterSpacing: 0.3,
                    fontFamily: FONT, cursor: exporting != null ? "default" : "pointer",
                    opacity: exporting != null && exporting !== r ? 0.5 : 1,
                    whiteSpace: "nowrap",
                  }}
                >{exporting === r ? "\u2026" : `Rd ${r}`}</button>
              ))}
              {/* The fifth button on a four-round cup. Amber, because it is
                  the one somebody actually wants when the wheels come off. */}
              <button
                onClick={() => exportScores(null)}
                disabled={exporting != null}
                style={{
                  flex: "1 1 110px", padding: "9px 10px", borderRadius: 8,
                  background: BC.amber, border: `1px solid ${BC.amber}`, color: ON_AMBER,
                  fontSize: FS.small, fontWeight: 800, letterSpacing: 0.3,
                  fontFamily: FONT, cursor: exporting != null ? "default" : "pointer",
                  opacity: exporting != null && exporting !== EXPORT_ALL ? 0.5 : 1,
                  whiteSpace: "nowrap",
                }}
              >{exporting === EXPORT_ALL ? "\u2026" : "All scores"}</button>
            </div>
          </div>
          {/* Only drawn when crash reporting is switched on at all, so a build
              without a DSN has nothing here. It is how a director confirms the
              wiring from a phone: tap, then look for it in Sentry. */}
          {reportingEnabled() && (
            <>
              <div style={{ ...TournHeadStyle, margin: "14px 0 6px" }}>Crash reporting</div>
              <div style={TournCardStyle}>
                <button
                  onClick={() => {
                    reportError(new Error("Test error sent from Admin"), { tags: { source: "admin-test" } });
                    notify("Test error sent", "success");
                  }}
                  style={{ minHeight: 44, padding: "9px 14px", borderRadius: 8, background: BC.inp, border: `1px solid ${BC.bdr}`, color: BC.t1, fontSize: FS.small, fontWeight: 700, fontFamily: FONT, cursor: "pointer" }}
                >Send test error</button>
              </div>
            </>
          )}
        </div>
      )}
      <ConfirmModal modal={confirmModal} />
    </div>
  );
}
