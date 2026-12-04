import { Fragment, useState, useEffect, useMemo, useRef, Suspense } from "react";
import { createPortal } from "react-dom";
import { BC, FONT, ON_ACCENT, SHADOW, ALPHA, ON_AMBER, HOLE_BANNER, FS, teamColor, VP_BAND } from "../theme";
import { realPlayers } from "../lib/players";
import { TOURNAMENT_ID, BOOTSTRAP_DIRECTOR, SPECTATOR_ID } from "../firebase";
import { PROVIDERS } from "../lib/auth";
import { ACCOUNTS_COL } from "../lib/accounts";
import { GUEST_USER, isGuest } from "../lib/guest";
import { TROPHY_PHOTO, LOGO_TEAM_A, LOGO_TEAM_A_WHITE, LOGO_TEAM_B, TROPHY_SILHOUETTE, DEFAULT_TEAM_NAMES, TOURNAMENT_TITLE, TOURNAMENT_LOCATION, FORMATS, NASSAU_DEFAULT, DEFAULT_FORMAT, DIRECTOR_CODE, describeAllowance, formatIsSharedBall, SCORING_TYPE_MATCH, SCORING_TYPE_TOTAL, SCORING_TYPE_POINTS, HOLE_SCORING_FORMAT, HOLE_SCORING_BEST_BALL, resolveScoring, HOLE_RULE_COUNTING, HOLE_RULE_FIXED, HOLE_METHOD_LABELS, HOLE_METHOD_DESCRIPTIONS } from "../constants";
import { fmtScore, resolveHolePars, resolveHoleHcps, computeMatchResult, getRoundCH, lockForRound, totalUnit, segmentState, segmentOptsFor, holeFormatFor, settlesOnTotal, verdictText, statusText, segmentLeader, nassauSegmentVisibility, sharedBallScore } from "../scoring";
import { holeFill } from "../lib/holeFill";
import { ROUND_LOCKS_COL, roundLockState, LOCK_OPEN, LOCK_FINAL, LOCK_STATE_LABEL } from "../lib/roundLocks";
import { SCORE_EDITS_COL } from "../lib/scoreEdits";
import { revealState, HOLE_COUNT, COUNTDOWN_HASH } from "../lib/reveal";
import { useFitDensity } from "../lib/useFitDensity";
import ErrorBoundary from "./ErrorBoundary";
import { SyncBanner } from "./SyncBanner";
import { UpdateBanner } from "./UpdateBanner";
import { AppHeader, HEADER_SLOT_ID, HEADER_TOAST_TOP } from "./AppHeader";
import { Popup, ConfirmModal } from "./Popup";
import { CtpPrompt } from "./CtpPrompt";
import { DirectorFinalizeAlert, FinalizeRoundSheet } from "./FinalizeRound";
import { MissingCardNote, CardSignerNote, SignCardSheet, SignedCardPanel } from "./CardSignature";
import { SideBets } from "./SideBets";
import { AccountView } from "./AccountView";
import { TripInfo } from "./TripInfo";
import { PlayersView } from "./PlayersView";
import { CONFIG_COL, PHOTOS_CONFIG_ID } from "../lib/media";
import { REPORTS_COL } from "../lib/mediaReports";
import { tapFeedback } from "../lib/platform";
import { SegmentedToggle, SegRule, StickyTop, Banner, Toast, HoleNavigator, ScoreButtonRow } from "./ui";
import { GroupSwitcher } from "./GroupSwitcher";
import { useConfirm } from "../lib/useConfirm";
import { EditionSwitcher } from "./EditionSwitcher";
import { EditionBanner } from "./EditionBanner";
import { GhinLinkButton, GhinSyncButton } from "./GhinLink";
import { TeamLeaderboard } from "./Leaderboard";
import { RoundSummarySheet } from "./RoundSummarySheet";
import { FullScorecard } from "./FullScorecard";
import { FieldCard } from "./FieldCard";
import { BuyInEditor } from "./BuyIns";
import { LowNetCard } from "./LowNetCard";
import { MoneyHoleCard } from "./MoneyHoleCard";
import { MoneyHoleSetup } from "./MoneyHoleSetup";
import { MoneyHolePrompt } from "./MoneyHolePrompt";
import { TurnCard } from "./TurnCard";
import { MatchStatusBar } from "./MatchStatusBar";
import { MatchSetup } from "./MatchSetup";
import { GROUPS_COL, DEFAULT_TEE_INTERVAL, TEE_SLOTS, groupIndexForMatch, scoringUnits, unitForPlayer, readableUnits, teeTimeList, expandTeeTimes, stripAMPM, formatGroupsByTeam, formatPerSide } from "../lib/groups";
import { groupKey, tagAheadOfPlay, OVERRIDE_KEY } from "../lib/ctp";
import { MAX_ROUND_COUNT } from "../lib/rounds";
import { inField, strokeMapsFor, moneyHole, moneyHoleRoundsIn, moneyHolePlaysRound } from "../lib/betting";
import { SIDE_BETS_COL } from "../lib/sideBets";
import { LEDGER_COL, DUES_SETTINGS_ID } from "../lib/ledger";
import { BUDGET_COL } from "../lib/budget";
import { EDITIONS_COL } from "../lib/editions";
import { TRIP_SETTINGS_ID } from "../lib/tripInfo";
import { sigForCard, cardComplete, missingForCard, skippedHoles, cardState, withdrawnIds, matchCard, waveCard } from "../lib/cardSigs";
import { useHoleAdvance, nineComplete } from "../lib/useHoleAdvance";

// ── Score Entry ──
// The app's scoring vocabulary (hole strip, deep-green Par/Hole/HCP banner,
// two-row match status bar, vertically-stacked PlayerScoreCards with stroke
// dots and net display, par-relative score buttons with auto-shift,
// auto-advance with toast) on top of the per-round / per-match /
// multi-format data model. Receives `matches` (from bc_matches) and
// `holeData` (from bc_holes), and leans on computeMatchResult /
// calcCHForCourse for the math.
//
// The round selector this view used to carry is gone: entry is gated to the
// current round (see "The round gate" above), so there is nothing left to
// select between and no strip of rounds at the top either.

// The ring drawn around the current hole. Its look is the OFFSET — a
// hairline of page showing between the amber chip and the amber ring — so
// closing that gap does not shrink the ring, it deletes it. Width plus
// offset is how far the thing reaches past the cell, and since an outline
// is invisible to layout, that reach is also what the strip has to leave
// under itself. See renderHoleCell.
const HOLE_RING = { width: 2, offset: 1 };
// The match box's status bar, in pixels — the one dimension of it the SCREEN
// needs as well as the component does, because the box's height ceiling is
// the bar plus the two cards under it. Kept here rather than exported from
// the component so it sits with the screen's other fixed measurements.
const MATCH_BAR_H = 22;
const HOLE_RING_REACH = HOLE_RING.width + HOLE_RING.offset;

// Exported ONLY so screens.mount.test can render it. It has no other call
// site and never will — this is the app's own scoring screen, not a component
// anything else composes. It is exported because it is the one screen that
// shipped dead on tap (a const read five lines above its declaration, which
// is a ReferenceError on every render that has a match to score) while lint,
// build and 1279 unit tests stayed green, and because it is the screen the
// whole tournament is entered through. See the mount test's header.
export function ScoreEntry({ user, matches, holeData, onSaveHole, tPlayers, courses, tRounds, notify, teams, hcpOverrides, teeAssignments, roundLocks, rounds, currentRound, groups, ctpData, onSetCtp, onConfirmCtp, buyIns, cardSigs, onSignCard, onAttestCard, onUnsignCard }) {
  const userPid = user.player_id;
  // This screen is worked from, not read down — four players' scores have to
  // be reachable without scrolling to the one at the bottom. It measures the
  // room it has and sizes its parts to fit. See lib/useFitDensity.
  const fitRef = useRef(null);
  const { sizes: fit } = useFitDensity(fitRef);
  const isDirector = !!user.isDirector;

  // ── Hooks (always fire, in stable order) ──
  const [activeMatchId, setActiveMatchId] = useState(null);
  // A director's explicit choice of TEE GROUP, within the match on screen, or
  // null for "the one I am in". Only ever offered on a format whose match
  // spans several — see `units` below and the picker further down.
  const [pickedUnit, setPickedUnit] = useState(null);
  // A director's explicit choice of round. null means "follow the tournament",
  // which is what everybody starts on and what everybody who is not a director
  // is pinned to. Held here rather than lifted, for the same reason the match
  // selection is: it is which round THIS SCREEN is pointed at, not a fact about
  // the tournament, and two directors' phones may honestly be on different ones.
  const [pickedRound, setPickedRound] = useState(null);
  // ── The safety catch on a closed round ──
  // The match id editing has been ARMED for, or null. An off-round screen opens
  // read-only: a director who came to look at Round 1 can brush a score button
  // and nothing happens. Arming takes a confirmation that names the change,
  // and it is per MATCH — walking to another group, or back to the live round,
  // drops it (see the effect below), so it can never be left on behind you.
  const [armedMatchId, setArmedMatchId] = useState(null);
  const { confirm, confirmModal } = useConfirm();
  const [showScorecard, setShowScorecard] = useState(false);
  // Closest-to-the-pin prompt — the 0-based index of the par 3 it is asking
  // about, or null. `promptedCtp` is the session guard that keeps it to ONE
  // automatic appearance per round+hole per GROUP (see maybePromptCtp);
  // tapping the par-3 CTP chip re-opens it deliberately and ignores the guard.
  const [ctpPrompt, setCtpPrompt] = useState(null);
  const promptedCtp = useRef({});
  // The money-hole heads-up. True while the popup is up; `promptedMoneyHole`
  // is the session guard that keeps it to ONE appearance per round per GROUP,
  // the same shape the CTP guard has and for the same reason — a cleared and
  // re-entered score on the hole before it must not announce the money hole
  // twice, and the group after it must still be told.
  const [moneyHolePrompt, setMoneyHolePrompt] = useState(false);
  const promptedMoneyHole = useRef({});
  // The turn card — the group's gross front nine, put up once as they reach
  // the 10th (components/TurnCard). Third of the three popups this screen
  // raises by itself, and the same session-guard shape as the other two:
  // keyed per CARD per round, because one phone keeps more than one of them.
  const [turnCard, setTurnCard] = useState(false);
  const promptedTurn = useRef({});
  // The sign sheet. Only reachable from the promoted Full Scorecard button,
  // which only promotes on a complete card — see components/CardSignature.
  const [showSign, setShowSign] = useState(false);
  // The header's right-hand slot, which the director's group chip portals
  // into (components/AppHeader). Read in an effect rather than during render:
  // the header and this screen commit together, so the box is not in the
  // document yet the first time this renders. One extra render on mount, and
  // null on any screen where the header isn't mounted.
  const [headerSlot, setHeaderSlot] = useState(null);
  useEffect(() => { setHeaderSlot(document.getElementById(HEADER_SLOT_ID)); }, []);

  // THE GATE, resolved. The round this screen is pointed at: the tournament's
  // current round unless a director has deliberately picked another one, and
  // only ever a round that still exists — a pick left standing while the round
  // it named was deleted falls back rather than pointing at nothing.
  const viewRound = (isDirector && pickedRound != null && rounds.includes(pickedRound))
    ? pickedRound
    : currentRound;
  // Off the round everybody else is on. Every warning below keys off this one
  // value, so there is no state where the screen is somewhere unexpected and
  // one of the three tells has been forgotten.
  //
  // A null currentRound — every round finalized, the event over — counts as
  // off-round for anything the director opens. There is no live round to be
  // ON, and that is the state where a stray edit is LEAST likely to be
  // noticed, so it is the last state that should go unmarked.
  const offRound = viewRound != null && viewRound !== currentRound;

  // Only the viewed round's matches exist as far as the scoring surface is
  // concerned — a match from another round is not merely hidden, it is not
  // reachable, so no stale selection can put a score in it.
  const roundMatches = useMemo(
    () => matches.filter(m => m.round === viewRound),
    [matches, viewRound]
  );
  const myMatches = useMemo(
    () => roundMatches.filter(m => [...m.teamA, ...m.teamB].includes(userPid)),
    [roundMatches, userPid]
  );
  // What the switcher lists, which is the one place that DOES cross rounds:
  // every match in the tournament for a director, nothing for anybody else.
  const switchable = useMemo(
    () => (isDirector ? [...matches].sort((a, b) => (a.round - b.round) || ((a.matchNumber ?? 0) - (b.matchNumber ?? 0))) : []),
    [isDirector, matches]
  );
  // A director can score ANY group in the round on screen.
  const scorable = isDirector ? roundMatches : myMatches;

  // Resolved, not stored — the selection is re-derived from the matches the
  // gate currently allows. When a round is finalized under a player's feet,
  // a held `activeMatchId` simply stops matching and the screen falls to the
  // new round's match instead of scoring into the closed one.
  // Own match first when there is one, so the tab still opens where it always
  // did for a director who is also playing; `scorable[0]` only carries a
  // director who is not in this round's draw at all.
  const match = scorable.find(m => m.id === activeMatchId) || myMatches[0] || scorable[0] || null;
  // Read-only until armed, and only ever on a closed round. `armedMatchId` is
  // compared against the match ACTUALLY on screen rather than the one that was
  // armed, so a selection that resolves elsewhere — a match deleted, a round
  // finalized under the director's feet — lands read-only rather than carrying
  // an arming that was granted for something else.
  const editLocked = offRound && armedMatchId !== match?.id;
  // Dropping the arming is a state update in an effect rather than a
  // derivation, because it has to survive the round going back to live: the
  // condition that would clear it (`offRound`) stops being true at the same
  // moment, so nothing derived would ever fire.
  useEffect(() => {
    if (armedMatchId != null && armedMatchId !== match?.id) setArmedMatchId(null);
  }, [armedMatchId, match?.id]);
  const tr = match ? tRounds.find(t => t.round_number === match.round) : null;
  // Round handicap lock (src/lib/roundLocks.js). When present, the course
  // pointer and the hole tables come from the snapshot so this screen shows
  // exactly the strokes the leaderboard is scoring with — not a fresh
  // derivation off whatever the course/handicap data says right now.
  const lock = match ? lockForRound(roundLocks, match.round) : null;
  const course = (lock || tr) ? courses.find(c => c.id === (lock?.course_id || tr?.course_id)) : null;
  const format = tr?.format || DEFAULT_FORMAT;
  // Per-round default tee — used as a per-player fallback in stroke maps
  // below. Per-player assignments from `teeAssignments[round][pid]` take
  // precedence; this is the "everyone is on the same tee" default.
  const roundTee = tr?.tee_box;
  const holePars = resolveHolePars(course, lock);
  const holeHcps = resolveHoleHcps(course, lock);

  // scoresAt takes the ROUND, not the match: the reader it returns is handed
  // to useHoleAdvance and kept in a ref there, and a closure over the whole
  // match object is enough for React Compiler to give up memoizing this
  // component. A round number cannot be mutated behind its back.
  const pidsOf = (m) => (m ? [...m.teamA, ...m.teamB] : []);
  const scoresAt = (rnd) => (pid, h) => (rnd == null ? 0 : (holeData[`${pid}_${rnd}`] || {})[h] || 0);
  const matchPids = pidsOf(match);
  const getScore = scoresAt(match?.round ?? null);
  // ── What a CARD holds on a hole ──
  // One man's score, or the single ball a shared-ball side posted between
  // them (scoring.sharedBallScore). onTapScore writes every pid on the card,
  // so the two partners agree by construction — reading the SIDE's ball
  // rather than partner one's is what keeps that a fact rather than a hope,
  // and what stops this screen printing a different gross from the one the
  // engine scored the hole on.
  const cardScore = (pids, h) => (pids.length > 1
    ? (sharedBallScore(pids.map(p => getScore(p, h))) || 0)
    : getScore(pids[0], h));

  // Whose side the ▲/▼ is read from. Normally that is settled by the match
  // itself, but a director scoring somebody else's group is in neither side
  // of it — and falling through to "B" would silently invert every glyph on
  // screen. Their roster team answers it instead, so the strip reads from the
  // same side it does on their own card.
  //
  // Declared up here rather than beside the strip it was written for, because
  // the scoring unit below now needs it too: which tee groups a sealed round
  // will show you is a question about whose side you are on.
  //
  // Null-safe on `match`, which the old position did not have to be: up here
  // it runs before the no-match empty states below return.
  const inMatch = matchPids.includes(userPid);
  const userTeam = inMatch
    ? (match?.teamA?.includes(userPid) ? "A" : "B")
    : (tPlayers.find(p => p.player_id === userPid)?.team === "B" ? "B" : "A");
  // ── The blackout, on the phone doing the scoring ─────────────────
  // A sealed round (lib/reveal.js) is entered exactly as it always was —
  // this screen keeps every score, including the two opponents in a mixed
  // foursome, because somebody has to write them down. What it stops
  // printing is what they COME TO: the running match state under each hole,
  // and, on the card behind the Full Scorecard button, the other side's
  // numbers and the running line. Those are the round, and the round is not
  // known until the cards are turned over at the house.
  const roundSeal = revealState(tRounds, match?.round);
  const conceal = roundSeal.concealing ? { through: roundSeal.through, side: userTeam } : null;
  // ── Whose card this screen is, at all ────────────────────────────
  // Every card opened from the Scoring tab shows the reader's own side only
  // when the match is bigger than a foursome. On every 1- and 2-man format
  // the match IS the foursome — those four walked it together and wrote all
  // four rows between them — so nothing there moves. Team Best Ball's match
  // is the whole side across four tee waves, so the eight opposite are a
  // different group on a different tee that this phone never saw, and their
  // card is not this one.
  //
  // Deliberately NOT tied to the reveal. This tab is the COURSE tool; the
  // detailed result of a finished round is read off the Leaderboard, which
  // draws both sides in full the moment the round stops concealing. So the
  // other side never has to arrive here at all — and a rule with no timing in
  // it cannot be got wrong by a lock state landing in the wrong order.
  //
  // Structural rather than a check on the format's name: anything whose match
  // outgrows a foursome lands on the safe side of it.
  // Superseded on the one format that set it: Team Best Ball's card is now
  // cut to the FOURSOME (see `foursomeCard` below), so there is no other
  // side on it to withhold. Left in place because it is the rule for any
  // future format whose match outgrows a foursome without being drawn into
  // waves — and inert whenever a foursome is passed.
  const ownSideOnly = formatPerSide(format) == null;

  // ── The scoring unit: this screen is a TEE GROUP, not a match ────
  // On every 1- and 2-man format the match IS the foursome, so the unit is
  // the match and none of this moves. A team format's match is the whole
  // side — the closing round is one match holding sixteen players across four
  // tee times — and drawing that as one card put sixteen score rows on a
  // phone, which is not a scoring screen, it is a roster.
  //
  // Whoever is keeping the card is keeping it for the people they are walking
  // with. See lib/groups.scoringUnits; the match is still what the group is
  // scored INTO, so the engine sums the side's best N across all four waves
  // exactly as before. Nothing about a result moves; only who is on screen.
  const units = useMemo(
    () => (match ? scoringUnits({ match, groups: groups?.[match.round], formatId: format }) : []),
    [match, groups, format]
  );
  // ── What a sealed round will let you walk to ─────────────────────
  // The group picker exists so a DIRECTOR can enter scores for a group they
  // are not in, and on the closing round that is four tee times deep. Which
  // means the crown, on the one round of the tournament nobody is allowed to
  // know the state of, was four taps from every score in it — the opposing
  // side's cards included, on the phone of a man who is also playing in it.
  //
  // Nothing was wrong with the seal. lib/reveal takes the round away from the
  // scoreboard, the Betting tab and the Data tab, and the card behind the Full
  // Scorecard button hides the other side past the reveal. This screen is the
  // documented exception — somebody has to write the numbers down — and the
  // exception was written for a MIXED FOURSOME, where the two opponents you
  // are keeping are the two you can see anyway. A picker that walks the whole
  // draw is a different thing, and it arrived after that reasoning.
  //
  // So: on a concealing round the picker does not take you to the OTHER SIDE
  // at all. Your own side's other waves stay reachable, which is the same
  // line every other surface in the app draws — a team is never hidden from
  // itself (see the note at the top of lib/reveal), and a director checking
  // their own side's card is not learning the result.
  //
  // ── AND THERE IS NO WAY THROUGH IT ────────────────────────────────
  // It used to be a padlock with a confirm behind it: the other side's waves
  // were listed, tapping one asked "you are trying to access the other team's
  // scores", and Proceed showed them. That is a door, and a door is what the
  // blackout is not allowed to have. The man holding it is a director who is
  // also PLAYING in the round — the single reader the seal exists to keep
  // honest — and a one-tap confirm in front of a spoiler is not a safeguard,
  // it is a speed bump with the ending on the other side of it. It also made
  // the guarantee conditional on a man's self-restraint, which is precisely
  // the thing this app refuses to build: every other surface subtracts the
  // numbers rather than trusting a screen not to draw them.
  //
  // Nothing is stranded by closing it. A wave is scored by the men walking
  // it — any of the other side's eight can post their own group's card from
  // their own phone — so the director's picker was never the only way in,
  // only the widest. The moment the round is turned over and finalized the
  // seal lifts of its own accord and every wave is reachable again, which is
  // when a correction is made anyway.
  const sealedToOwnSide = !!conceal;
  // Which side of the DRAW a player is on, because that is what a card is
  // scored into. See lib/groups.readableUnits for what a sealed round then
  // does with it, and for the floor that used to step over this filter
  // entirely on an undrawn closing round.
  //
  // Asked of the ROUND rather than of `match`, because a unit can now hold
  // more than one. Read off `match.teamA` alone, a man in the OTHER match of
  // a singles foursome is in neither of its sides and falls through to "B" —
  // so a Mash Brothers man opening a sealed singles round had his own
  // teammate filtered off the screen as the opposition. A team is never
  // hidden from itself; that is the rule readableUnits is built on.
  //
  // The roster is the fallback for a man the draw has not placed. Nothing on
  // a card is scored off it, but he has to be on one side or the other to be
  // asked about at all.
  const sideInRound = (pid) => {
    const m = matches.find(x => x.round === match?.round
      && [...x.teamA, ...x.teamB].includes(pid));
    if (m) return m.teamA.includes(pid) ? "A" : "B";
    return tPlayers.find(p => p.player_id === pid)?.team === "B" ? "B" : "A";
  };
  const otherSidePlayer = (pid) => sideInRound(pid) !== userTeam;
  const { open: openUnits, floor: floorUnit } = readableUnits({
    units, sealed: sealedToOwnSide, otherSide: otherSidePlayer,
  });

  // The reader's own group unless a director has deliberately picked another.
  // Resolved, never stored — a pick that stops matching (the round moved, the
  // draw changed under them, the seal took it back) falls back to their own
  // group rather than pointing at players who are no longer grouped that way.
  //
  // The final `floorUnit` is the floor: a screen has to be about somebody, and
  // it is only reached when the reader's own side has no group at all, which
  // is a draw nobody has finished making. On a sealed round it is cut to the
  // reader's own side — see lib/groups.readableUnits, where that cut and the
  // reason for it live.
  const unit = openUnits.find(u => u.key === pickedUnit)
    || unitForPlayer(openUnits, userPid)
    || openUnits[0]
    || floorUnit
    || null;
  const unitPids = unit?.pids || [];

  // ── The MATCHES on screen ────────────────────────────────────────
  // One, on every round but singles. A singles unit is the whole tee group
  // (lib/groups.scoringUnits), which is two 1v1 matches, and both of them are
  // drawn — each in its own bordered box under its own status bar. The four
  // men walked it together and marked each other's cards; splitting them
  // across two phones is what this undoes.
  //
  // Resolved out of the unit rather than handed down, because `scoringUnits`
  // is given ONE match and cannot know what else the group holds. In tee
  // order: a group is built match by match (lib/groups.matchSeq), so the
  // match owning the earliest name in it leads.
  const unitMatches = useMemo(() => {
    if (!match) return [];
    if (formatPerSide(format) !== 1) return [match];
    const inUnit = matches.filter(m =>
      m.round === match.round && [...m.teamA, ...m.teamB].some(p => unitPids.includes(p)));
    if (inUnit.length < 2) return [match];
    const at = (m) => Math.min(...[...m.teamA, ...m.teamB]
      .map(p => (unitPids.indexOf(p) < 0 ? 99 : unitPids.indexOf(p))));
    return [...inUnit].sort((a, b) => at(a) - at(b));
    // unitPids is settled by the unit's key; listing it would re-run on every snapshot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match, format, matches, unit?.key]);

  // More than one match on screen — the trigger for the boxes, and for the
  // per-hole status rows and the Nassau row standing down. Not a check on the
  // format's name: anything that ever puts two matches in front of one phone
  // lands on the side of it that can say which is which.
  const boxed = unitMatches.length > 1;

  // What the cards, the hole strip and the auto-advance are about. `matchPids`
  // stays the MATCH's roster and is still what decides a signature: a card is
  // signed by somebody in the match, and on a team round the card is the
  // side's, not the foursome's.
  //
  // Boxed, it is every man in the unit who is in one of the matches being
  // drawn — never the unit's raw pids. A director can drop somebody into a
  // tee group who is in no match of that round, and they would have no card
  // here to be on; counting them anyway would leave the turn card, the CTP
  // prompt and the money-hole heads-up waiting on a hole nobody can post.
  const cardPids = boxed
    ? unitMatches.flatMap(m => [...m.teamA, ...m.teamB].filter(p => unitPids.includes(p)))
    : unitPids;

  // Every match on screen, scored. On every round but singles this is the one
  // entry it has always been; `result` is still the READER's match, so the
  // Full Scorecard, the signature, the seal and the hole strip are all
  // unmoved — only the card stack knows there is more than one.
  const results = useMemo(
    () => new Map(unitMatches.map(m => [m.id, computeMatchResult(
      m, holeData, courses, tRounds, tPlayers, format, hcpOverrides, undefined, teeAssignments, roundLocks,
    )])),
    [unitMatches, holeData, courses, tRounds, tPlayers, format, hcpOverrides, teeAssignments, roundLocks]
  );
  const result = (match && results.get(match.id)) || null;

  // ── The CARDS on screen ──────────────────────────────────────────
  // One per player, or one per SIDE on a shared-ball format (scramble,
  // pinehurst): the side plays one ball and one tap posts it to both men, so
  // it is one card with both names on it. See onTapScore for the write side.
  //
  // Asked of a MATCH rather than of the unit, because a boxed screen draws
  // each match's own two rows inside its own border. Derived up here rather
  // than inside the render it was written for, because the turn card at the
  // 10th has to draw the same rows the score buttons do — built a second time
  // down there, a scramble side would be two identical lines on one of the
  // two screens and one line on the other.
  const sideCards = (sidePids) => {
    const inUnit = (sidePids || []).filter(pid => cardPids.includes(pid));
    if (!formatIsSharedBall(format)) return inUnit.map(pid => [pid]);
    return inUnit.length ? [inUnit] : [];
  };
  const cardsForMatch = (m) => ({ a: sideCards(m?.teamA), b: sideCards(m?.teamB) });

  // ── The waves, for anything that draws more than one of them ─────
  // A match played across several tee times is drawn on the Scoring tab one
  // wave at a time — that is the whole of scoringUnits — but the Full
  // Scorecard behind it is the MATCH, so it holds every wave at once. As a
  // flat list of eight that put the four men who actually walked together
  // four rows apart, in an order that matches nothing anybody saw.
  //
  // So the card is handed the waves themselves, in tee order and labelled by
  // the time they went off, and groups its rows under them. `times` is lifted
  // out of the group picker below, which is where it used to live, so the
  // label on a wave here and the label on its pill down there cannot drift.
  const teeTimes = expandTeeTimes(teeTimeList(tr), units.length);
  const cardWaves = units.length > 1
    ? units.map((u, i) => ({
      key: u.key,
      label: u.groupIdx == null ? "UNGROUPED" : (stripAMPM(teeTimes[u.groupIdx]) || `WAVE ${i + 1}`),
      pids: u.pids,
    }))
    : null;

  // Which hole is showing, when it moves on by itself, and the toast during
  // the wait — see lib/useHoleAdvance.
  const { activeHole, goToHole, editing, toast, positionOn } =
    useHoleAdvance({ matchId: unit?.key ?? null, pids: cardPids, getScore, hold: ctpPrompt != null });

  const par = holePars[activeHole];
  const hcp = holeHcps[activeHole];

  // ── Signature state for the card on screen ──
  // Derived, never stored: `sig` is looked up out of the live subscription
  // every render, so a signature landing on another player's phone locks
  // this one's score buttons in the same beat it appears on theirs.
  //
  // `withdrawn` is read by both of the lines under it, so it is declared
  // FIRST. It used to sit between them, which is a temporal dead zone and not
  // a style question: `const` does not hoist a value, so `cardState(match,
  // sig, withdrawn)` threw ReferenceError on every render that had a match to
  // score, and the Scoring tab was the error boundary instead. It went
  // unnoticed because the throw needs a match — a round with no draw yet
  // short-circuits the ternary and renders fine, which is what the live cup
  // looked like the day it landed.
  //
  // Who has walked in. A withdrawal is a flag on the roster row, and it is
  // what stops three partners being left with a card that can never be
  // signed — see lib/cardSigs. Scoring is untouched: his holes still count.
  const withdrawn = useMemo(() => withdrawnIds(tPlayers), [tPlayers]);
  // ── What a match box's status bar says ───────────────────────────
  // ABSOLUTE — it names the leader — where every other verdict on this screen
  // is from the reader's own side. The reason is that a boxed screen holds a
  // match the reader may be in neither side of: the man in the OTHER match of
  // this foursome, or a director scoring the group, would read "2 UP" as his
  // own. `statusText` already answers from Team A's side, so the name in
  // front of it is what settles which side that is; level is TIED and gets no
  // name, because there is nobody to name. See components/MatchStatusBar.
  //
  // OVERALL is the bar's own primary text, so it is not also a chip. What is
  // left is FRONT and BACK, gated by the same nassauSegmentVisibility the
  // badge row uses — on a round that is not played as a Nassau there are no
  // chips at all and the bar is one line.
  const sideName = (m, side) => (side === "A" ? m.teamA : m.teamB)
    .map(pid => tPlayers.find(p => p.player_id === pid)?.name || pid)
    .join(" / ");
  const matchBar = (m, r) => {
    // ── The seal, on the one header that could give it away ─────────
    // This screen is handed RAW holeData on purpose — somebody has to write
    // the numbers down — so `r` is fully scored on a concealing round and
    // this bar would print the result an hour before the room is together.
    // Everything else on the screen already stands down: the badge row is
    // gated on `conceal`, renderStatusCell locks every hole past
    // `conceal.through`, and the card behind the Full Scorecard button hides
    // the other side. The bar is new, and the seal is not a rule it gets to
    // be exempt from.
    //
    // It says so rather than going blank, in the words the Full Scorecard's
    // own header uses: a box with no header reads as a box whose match has
    // not started.
    if (conceal) return { verdict: "🔒 SEALED", leader: null, settled: false, segments: [] };
    const st = r?.overall;
    if (!st) return { verdict: "—", leader: null, settled: false, segments: [] };
    const leader = st.played ? segmentLeader(st) : null;
    const { showFront, showBack } = nassauSegmentVisibility(m, r.holePoints);
    // A nine nobody has teed off on gets no chip at all, where the badge row
    // prints it as "—". That row is three fixed columns and has to fill them;
    // this bar is sized to what it holds, and a chip carrying no state is ink
    // spent saying the back nine has not happened yet.
    const chip = (key, label, seg) => (seg?.played
      ? { key, label, verdict: statusText(seg), leader: segmentLeader(seg) }
      : null);
    return {
      verdict: leader ? `${sideName(m, leader)} ${statusText(st)}` : statusText(st),
      leader,
      settled: !!st.complete,
      segments: [
        showFront ? chip("f", "FRONT", r.front) : null,
        showBack ? chip("b", "BACK", r.back) : null,
      ].filter(Boolean),
    };
  };

  const teamRound = formatGroupsByTeam(format);
  // ── THE CARD, which is not always the match ───────────────────────
  // On every format but Team Best Ball a card IS the match — four men, one
  // card, and everybody in the match is standing over it. Team Best Ball's
  // match is the whole SIDE across four tee times, so the four men on screen
  // are a foursome like any other and the card is theirs; the eight-a-side
  // match is a thing the engine computes, not a thing anybody signs.
  //
  // That is the whole of the difference, and it lives in lib/cardSigs. Every
  // question below — is it complete, who has not posted, who signed, who
  // still has to attest — is asked of this and answers the same way on every
  // round in the tournament.
  const card = match
    ? (teamRound ? waveCard(match, cardPids, unit?.groupIdx ?? null) : matchCard(match))
    : null;
  // The four men whose card this is, on a match bigger than one. Null on
  // every other format, where the match IS the foursome and the card is
  // already theirs. It is `card.pids` — the same four the signature is taken
  // from, so what a man reads and what he swears to cannot differ.
  //
  // Declared HERE rather than beside `ownSideOnly`, which is the rule it
  // supersedes and sits two hundred lines up: `const` does not hoist a value,
  // and reading `teamRound` from up there is a ReferenceError on every render
  // that has a match to score. This screen has shipped that exact bug once —
  // see the note above `withdrawn`.
  const foursomeCard = teamRound ? (card?.pids || null) : null;
  // ── Whether the per-hole status rows under the strips can be drawn ──
  // They say where ONE match stands after each hole, from the reader's own
  // side. A team round has no match small enough for that to mean anything
  // (see the note on the strips below); a boxed screen has two matches and
  // no way to say which of them a row is about — so each box carries its own
  // status bar instead, where the two names it concerns are directly under
  // it. The hole strips themselves stay in both cases: those are the group's
  // own progress, and the group is the one thing the screen is always about.
  const holeStatus = !teamRound && !boxed;
  // ── And whether the turn card may carry the match ────────────────
  // Same two exclusions, for the same two reasons, plus the seal. A team
  // round's match is the whole side across four tee times, so a verdict over
  // the four men in this popup would be a running score for holes they never
  // played; a sealed round's running state is the one thing the reveal exists
  // to hold back, and gross is what makes the turn card safe there at all.
  // See the note at the top of components/TurnCard.
  const turnBars = !teamRound && !conceal;
  const sig = card ? sigForCard(cardSigs, card) : null;
  const signState = card ? cardState(card, sig, withdrawn) : "open";
  const signed = signState !== "open";
  const complete = card ? cardComplete(card, holeData, withdrawn) : false;
  // Whether the Full Scorecard button is allowed to promote to the sign CTA.
  // A signature is a claim by somebody IN the match — `signed_by` lands on the
  // card and every attestation is checked against the roster of that match —
  // so a director looking at another group's card gets the read-only
  // scorecard, however complete it is. Attesting is already gated the same way
  // inside SignedCardPanel.
  const canSign = complete && (card?.pids || []).includes(userPid);
  const missingCard = card && !complete && !signed ? missingForCard(card, holeData, withdrawn) : [];
  // Holes the WHOLE group skipped, which is a different sentence from one man
  // missing one hole — see lib/cardSigs.skippedHoles. The match status on
  // screen is computed without them, so it is provisional until they are in.
  const skipped = card && !complete && !signed ? skippedHoles(card, holeData, withdrawn) : [];

  // ── The turn ─────────────────────────────────────────────────────
  // The 10th tee is where a wrong number is still cheap to fix: the group is
  // standing still, has just added up a nine, and somebody can still say "I
  // had a 5 there". An hour later that is an argument, and after the card is
  // signed it is a director's edit to a closed round. So once every man on
  // the card has all nine front holes in and the screen lands on the 10th,
  // the group's gross front nine goes up to eyeball. See components/TurnCard.
  //
  // An effect rather than a hook on the write path, which is where the CTP
  // and money-hole prompts fire from: this is about ARRIVING on the 10th, and
  // the group arrives 1.8 seconds after the tap, when auto-advance carries
  // them there. Fired from the tap it would open over the 9th and fight the
  // advance underneath it.
  //
  // The guards, in the order they matter:
  //   • there is a card, it is not signed, and the round is the one being
  //     played — a director opening a finished round to correct it is not a
  //     group walking to a tee
  //   • the screen is ON the 10th, and got there by ARRIVING rather than by
  //     walking back to it. `editing` is the hook's own word for the second
  //     one (lib/useHoleAdvance), and it is what keeps a finished card from
  //     re-raising the turn when somebody taps back to the 10th to fix a hole.
  //   • nothing else is up. A par-3 ninth raises the CTP prompt and a money
  //     hole on the 10th raises its heads-up, both a beat before this; the
  //     effect re-runs when they close, so this queues behind them rather
  //     than stacking on top.
  //   • every ACTIVE man on the card has the front nine in. Active, because a
  //     man who has walked in will never post his nine and the group would
  //     otherwise never reach the turn at all (lib/cardSigs.withdrawnIds).
  //   • once per card per round. A group walking back to the 4th and forward
  //     again is not asking to be shown it twice.
  useEffect(() => {
    if (!unit || signed || offRound) return;
    if (activeHole !== 9 || editing) return;
    if (ctpPrompt != null || moneyHolePrompt) return;
    const active = cardPids.filter(pid => !withdrawn.has(pid));
    if (!nineComplete(active, getScore)) return;
    if (promptedTurn.current[unit.key]) return;
    promptedTurn.current[unit.key] = true;
    setTurnCard(true);
    // getScore is rebuilt every render and cardPids is fixed for a unit; the
    // hole and the two popups above are what this actually waits on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHole, editing, unit?.key, holeData, signed, offRound, ctpPrompt, moneyHolePrompt]);

  // No more hooks below this line.

  // Switching, wherever it is offered from. Positions the incoming match in
  // the SAME render as the selection — leaving it to the effect below paints
  // the outgoing hole for a frame first, the same flash returning to the tab
  // used to have.
  //
  // Picking across rounds moves the ROUND too, in the same call: the switcher
  // is the only door out of the current round, and a selection that set the
  // match without setting the round would be resolved straight back by the
  // gate above. A pick landing back on the live round clears the override
  // rather than pinning it, so a director who wanders off and comes back is
  // following the tournament again instead of holding a round that happens to
  // match today.
  const switchToMatch = (id) => {
    const m = (isDirector ? switchable : scorable).find(x => x.id === id);
    if (!m) return;
    setPickedRound(m.round === currentRound ? null : m.round);
    setActiveMatchId(id);
    setPickedUnit(null);
    // The unit the incoming match will resolve to, worked out here rather than
    // waited for: useHoleAdvance is keyed on the unit now, so handing it the
    // match id would position the wrong thing and then reposition a frame
    // later — the flash this call exists to avoid.
    const nextFmt = tRounds.find(t => t.round_number === m.round)?.format || DEFAULT_FORMAT;
    const nextUnits = scoringUnits({ match: m, groups: groups?.[m.round], formatId: nextFmt });
    const nextUnit = unitForPlayer(nextUnits, userPid) || nextUnits[0] || null;
    positionOn(nextUnit?.key ?? m.id, nextUnit?.pids ?? pidsOf(m), scoresAt(m.round));
  };

  // Moving between the waves of one match. Same round, same match, same
  // scores — only which four people are on screen.
  const switchToUnit = (key) => {
    const u = units.find(x => x.key === key);
    if (!u) return;
    setPickedUnit(key);
    positionOn(u.key, u.pids, getScore);
  };

  // A director gets one control covering every group in every round, which
  // subsumes the multi-match case below — so the pills never render for one.
  // It lives in the app header's right-hand slot (components/AppHeader): it
  // is chrome, not part of the scoring flow, and up there it costs this
  // screen nothing at all — not a row, not a corner of one. Portaled rather
  // than lifted into the header, because what it switches is this screen's
  // own selection and that state has no business moving up two components to
  // be rendered in a band that has no idea a round is being scored.
  //
  // Rendered inside `shell` rather than in the two full-screen returns, so it
  // survives the empty states as well. That is what keeps "the tournament is
  // over" from being a dead end for the one person who still has work to do
  // in it — the crown is up there on that screen too, and it is the way back
  // into a finished round.
  const directorSwitching = isDirector && switchable.length > 1;
  const groupSwitcher = directorSwitching && headerSlot ? createPortal(
    <GroupSwitcher
      matches={switchable} current={match} currentRound={currentRound}
      roundLocks={roundLocks} tPlayers={tPlayers}
      userPid={userPid} onPick={switchToMatch}
    />, headerSlot,
  ) : null;

  // `1 0 auto` — grow to fill the view, never shrink below content. The
  // screen therefore fills a tall phone and, if even the tight density can't
  // fit a short one, spills into a normal scroll rather than clipping a
  // player card off the bottom.
  //
  // Nothing director-only hangs off the bottom of this any more: the whole
  // height belongs to the four player cards. See the note above ScoreEntry.
  //
  // ── ownScroll: the one branch that must NOT do that ──────────────
  // A screen whose content carries its own scroller has to be allowed to
  // shrink to the view, or the scroller never gets a height smaller than its
  // content and therefore never scrolls. That is the signed card (see
  // SignedCardPanel): a scrollable scorecard with the attest row pinned under
  // it, both of which need the panel to have been given the viewport's height
  // and not the scorecard's.
  //
  // Left as `1 0 auto` it broke in a way only a phone could show. The shell
  // took the whole scorecard's height, the panel handed all of it to the
  // inner box, and the attest row landed the better part of a thousand pixels
  // below the fold — reachable only by scrolling the page. A finger cannot:
  // it lands inside that inner box, which IS a scroll container and has
  // nothing to scroll, so the touch is swallowed there and never chains out
  // to the app body that could have moved. A mouse wheel chains straight past
  // it, which is why every desktop test of this passed.
  const shell = (children, { ownScroll = false } = {}) => (
    <div ref={fitRef} style={{
      fontFamily: FONT,
      display: "flex", flexDirection: "column",
      flex: ownScroll ? "1 1 auto" : "1 0 auto", minHeight: 0,
    }}>
      {/* Portals to the app header's right-hand slot — occupies nothing here,
          on any branch. */}
      {groupSwitcher}
      {children}
      {/* Pinned to the app header band and kept to one line, because
          everything below that band on this screen is a tappable hole — see
          AppHeader's HEADER_TOAST_TOP and ui's Toast. */}
      <Toast message={toast} top={HEADER_TOAST_TOP} oneLine />
      {/* The closed-round catch asks through this. On `shell` rather than in
          the branches, so the question can be asked from anywhere on the
          screen — including the banner, which renders above the fold on the
          signed card too. */}
      <ConfirmModal modal={confirmModal} />
    </div>
  );
  const empty = (icon, title, sub) => shell(
    <div style={{ textAlign: "center", padding: "40px 20px", color: BC.t3 }}>
      <div style={{ fontSize: FS.display, marginBottom: 12 }}>{icon}</div>
      <div style={{ fontSize: FS.body, fontWeight: 700, color: BC.t2, marginBottom: 4 }}>{title}</div>
      {sub && <div style={{ fontSize: FS.small, lineHeight: 1.45 }}>{sub}</div>}
    </div>
  );
  // What a director is told on an empty state that is only empty for them:
  // the crown is in the header and it is the way out. Everybody else is told
  // nothing extra, because for them these screens really are the end of it.
  const viaCrown = directorSwitching ? " Use 👑 in the header to open any round." : "";

  // Nothing is open for scoring: either the schedule hasn't been built yet,
  // or the director has finalized the last round and the event is over.
  if (viewRound == null) return rounds.length === 0
    ? empty("⛳", "No rounds set up yet", "The tournament schedule hasn't been built.")
    : empty("🏆", "The tournament is over", `Every round is final. Head to the Leaderboard for the result.${viaCrown}`);

  // A guest is nobody on the roster, so they are in no match and never will
  // be — telling them they are "not in a Round 2 match" reads as something
  // the draw could fix. It cannot; they have no account. Said once, here,
  // rather than as a banner on every tab, because this is the only screen
  // in the app a guest cannot use.
  if (!match && isGuest(user)) return empty(
    "👀",
    "Scoring needs an account",
    "You're looking around as a guest, so there's no card with your name on it. Everything else is live — the Leaderboard, the draw on Matches, and ten years of it under More → Data."
  );

  if (!match) return empty(
    "⛳",
    `You're not in a Round ${viewRound} match`,
    myMatches.length === 0 && matches.some(m => [...m.teamA, ...m.teamB].includes(userPid))
      ? `Scoring is open for Round ${viewRound} only. Your other rounds are on the Matches tab.${viaCrown}`
      : `Check the Matches tab once the draw is made.${viaCrown}`
  );

  if (!course) return empty("⛳", `Round ${match.round} course not configured yet`);

  // ── Closest-to-the-pin ───────────────────────────────────────────────
  // The hole's standing tag, live from Firestore. `null` until some group
  // has claimed it.
  const ctpFor = (h) => ctpData?.[`${match.round}_${h}`] || null;

  // Where this match sits in the round's draw, and who its group is. Both
  // ride along on any tag this device makes, so the NEXT group to be asked
  // can be told whether the number in front of them came from behind them —
  // see lib/ctp. A match nobody has grouped, or one spread across two
  // groups, has no place in the order and says so with a null: unknown must
  // never read as "off first".
  const myGroupIdx = (() => {
    const gs = groups?.[match.round];
    if (!gs?.length) return null;
    const i = groupIndexForMatch({ groups: gs, match });
    return i < 0 ? null : i;
  })();
  const myGroupKey = myGroupIdx == null ? null : groupKey(groups[match.round][myGroupIdx]);

  // When the score just entered completes a par 3 for THIS group, pop the tag
  // popup on the device that entered it. Every group gets the prompt as they
  // walk off the green — an earlier group's tag shows in the popup as the
  // number to beat, so a group either claims the hole with a shorter distance
  // or passes and leaves it standing.
  //
  // Guards, in the order they matter:
  //   • a real score on a par 3 — clearing a score never opens it
  //   • the write must be the incomplete→complete TRANSITION: the tapping
  //     player had nothing on the hole yet, and everyone else already did.
  //     Without this, every later correction on a finished par 3 re-prompts.
  //   • once per round+hole PER GROUP per session, so a cleared-and-re-entered
  //     score doesn't ask twice. Per GROUP, because the session guard used to
  //     be keyed on the round and hole alone and a device scores more than one
  //     group: a director working down the draw was asked on the first match
  //     they entered and never again, so every group after it walked off the
  //     par 3 with the pin unasked. A pin holds one CLAIM PER GROUP (lib/ctp),
  //     so the guard is keyed by the claim this card would write — the tee
  //     group, or the card itself when the draw has not placed it, since an
  //     unknown group must not collide with another match's.
  //   • never once the director has settled the hole (approved) — that tag
  //     is the result, not a running claim
  const maybePromptCtp = (pids, h, score, priorScore) => {
    if (score <= 0) return;
    if ((holePars[h] || 4) !== 3) return;
    if (priorScore > 0) return;
    const key = `${myGroupKey || unit?.key || match.id}_${match.round}_${h}`;
    if (promptedCtp.current[key]) return;
    if (ctpFor(h)?.approved) return;
    if (!cardPids.every(p => pids.includes(p) || getScore(p, h) > 0)) return;
    promptedCtp.current[key] = true;
    setCtpPrompt(h);
  };

  // ── The money hole heads-up ──────────────────────────────────────────
  // One designated hole a round carries a pot of its own (see lib/betting),
  // and unlike the other three games it is over in fifteen minutes. A man who
  // learns on the Betting tab that evening that he three-putted the 18th for a
  // share of $80 was never told in time to care, so the app tells him on the
  // tee: score the hole BEFORE it, and this comes up while the group is still
  // walking.
  //
  // It asks nothing and writes nothing — everything about the money hole is
  // already going to be on the card, which is the whole difference between
  // this and the CTP prompt. It is an announcement, so its guards are about
  // announcing it ONCE, at the right moment, to a group it applies to:
  //
  //   • a real score, on the hole immediately before the money hole. A money
  //     hole on the 1st has no hole before it and never announces.
  //   • the incomplete→complete TRANSITION, so a later correction on the
  //     hole before does not re-announce
  //   • once per round per session
  //   • there has to be a pot — a game nobody has priced is not news
  //   • the money hole has to be PLAYED this round — a round the format
  //     rules out (a shared ball) or the director switched off must not have
  //     the app announce it on the tee of a round it will not pay out on.
  //   • somebody in THIS group has to be in it
  //   • and nobody in the group can have scored the money hole already, which
  //     is what stops a back-filled card announcing a hole that is played
  const moneyHoleNum = moneyHole(buyIns?.moneyHoleNumber);
  const moneyHoleIdx = moneyHoleNum - 1;
  const moneyHoleField = inField(realPlayers(tPlayers), buyIns?.moneyHoleIn);
  const moneyHoleFieldIds = new Set(moneyHoleField.map(p => p.player_id));
  const moneyHolePot = (buyIns?.moneyHoleAmount || 0) > 0
    ? moneyHoleField.length * buyIns.moneyHoleAmount : 0;
  // The rounds it is actually played in — what the pot divides by, so the
  // figure on the tee is the share of the rounds it PLAYS rather than of the
  // whole draw. A shared-ball round is not one of them. See lib/betting's
  // moneyHoleRoundsIn.
  const moneyHoleRoundList = moneyHoleRoundsIn(rounds, buyIns?.moneyHoleRounds, { tRounds, roundLocks });

  // The session guard is per GROUP, for the same reason the CTP one is: the
  // announcement is made to the men walking to that tee, and a device that
  // keeps two cards has two groups walking to it. Keyed on the round alone, a
  // director entering the draw announced it to whichever group they typed
  // first and to nobody after.
  const maybePromptMoneyHole = (pids, h, score, priorScore) => {
    if (score <= 0 || priorScore > 0) return;
    if (moneyHolePot <= 0) return;
    if (!moneyHolePlaysRound(match.round, buyIns?.moneyHoleRounds, { tRounds, roundLocks })) return;
    if (h !== moneyHoleIdx - 1) return;
    const key = `${myGroupKey || unit?.key || match.id}_${match.round}`;
    if (promptedMoneyHole.current[key]) return;
    if (!cardPids.some(p => moneyHoleFieldIds.has(p))) return;
    if (cardPids.some(p => getScore(p, moneyHoleIdx) > 0)) return;
    if (!cardPids.every(p => pids.includes(p) || getScore(p, h) > 0)) return;
    promptedMoneyHole.current[key] = true;
    setMoneyHolePrompt(true);
  };

  // Provisional by definition — `approved: false`. The director settles the
  // hole from Betting → CTP, and only that write freezes it.
  const saveCtp = async (winnerPid, feet) => {
    const h = ctpPrompt;
    setCtpPrompt(null);
    await onSetCtp(match.round, h, winnerPid, {
      distanceFt: feet, approved: false, taggedBy: userPid,
      groupKey: myGroupKey, groupOrder: myGroupIdx,
      byName: tPlayers.find(p => p.player_id === userPid)?.name || "",
    });
    const nm = tPlayers.find(p => p.player_id === winnerPid)?.name || "";
    // Through notify(), not the hole-advance toast: tagging a CTP is ordinary
    // app feedback, not part of the "this hole is done" sequence.
    notify(`🎯 CTP tagged — hole ${h + 1} · ${nm} ${feet} ft`);
  };

  // The other answer the prompt takes. A group that walks off a par 3 without
  // getting inside the standing tag is not saying nothing — they are saying
  // the tag is right, and that is the only thing that turns "nobody has been
  // asked" into "everybody has been asked and it stands". Recorded against
  // the reader's own player id, so a hole cannot be confirmed by a phone
  // nobody is holding.
  const confirmCtp = async () => {
    const h = ctpPrompt;
    if (h == null || !userPid) return;
    await onConfirmCtp?.(match.round, h, userPid, {
      groupKey: myGroupKey, groupOrder: myGroupIdx,
      byName: tPlayers.find(p => p.player_id === userPid)?.name || "",
    });
  };

  // ScoreButtonRow hands back the new gross directly (0 = cleared, which it
  // sends when the active button is tapped again), so no toggle logic here.
  //
  // `pids` is every player this one tap writes to — one, except on a
  // shared-ball side (scramble, pinehurst), where it is both partners: they
  // play one ball, so one tap posts the same gross to both of their
  // individual bc_hole_scores docs (see the card-group render below). The
  // per-player doc shape stays untouched — lib/scoreGuard is explicit that a
  // card belongs to the player who shot it — this just writes it twice.
  const onTapScore = async (pids, score) => {
    // A signed card is not editable. In practice this is unreachable — the
    // signed view replaces the score buttons entirely — but it is the write
    // path, and the screen it defends against is one another device can put
    // it into mid-tap. Cheap, and the alternative is a score that lands in a
    // card somebody has already sworn to.
    if (signed) return;
    // Read the hole and the (representative) existing score BEFORE the
    // write — the CTP trigger below needs to know this was a first entry,
    // and auto-advance can move activeHole while the save is in flight.
    const h = activeHole;
    const prior = cardScore(pids, h);
    // ── The catch on a closed round ──
    // The first tap does not enter a score, it asks. And it asks about THIS
    // tap by name — who, which hole, what it says now and what it would say —
    // because "are you sure?" is a question a thumb answers yes to without
    // reading, and the whole point here is the tap nobody meant to make.
    //
    // Saying yes applies that tap AND arms the match, so a director correcting
    // a card does not confirm eighteen times; the banner turns loud for as long
    // as it stays armed, and walking away from the match drops it. Saying no
    // leaves the round exactly as it was.
    if (editLocked) {
      const ok = await confirmEdit(pids, h, prior, score);
      if (!ok) return;
      setArmedMatchId(match.id);
    }
    // A stroke landing, felt rather than only seen. No-op on the web, and
    // never awaited — the score posts whether or not the taptic engine
    // answered. See lib/platform.
    tapFeedback();
    await Promise.all(pids.map(pid => onSaveHole(pid, match.round, h, score || null, tr?.course_id)));
    maybePromptCtp(pids, h, score || 0, prior);
    maybePromptMoneyHole(pids, h, score || 0, prior);
  };

  // What a tap asks. Lifted out of onTapScore only to keep the write path
  // readable — the banner's Edit button asks its own, shorter question, since
  // it is arming deliberately rather than intercepting a tap and has no score
  // to name.
  const confirmEdit = async (pids, h, prior, next) => {
    const who = pids.map(pid => tPlayers.find(p => p.player_id === pid)?.name || pid).join(" / ");
    const state = LOCK_STATE_LABEL[roundLockState(roundLocks, match.round)];
    const was = prior > 0 ? String(prior) : "no score";
    const now = next > 0 ? String(next) : "no score";
    return confirm({
      eyebrow: `Round ${match.round} · ${state}`,
      title: "Change a score in a closed round?",
      // The eyebrow says which round and that it is closed; the title says
      // it again. "This is not the round being played" made three.
      message: [
        `${who}, hole ${h + 1}: ${was} → ${now}.`,
        "",
        "It posts immediately and moves the leaderboard. The players in this match are not asked.",
        "",
        "Editing stays on for this group until you leave it.",
      ].join("\n"),
      confirmLabel: "Change it",
      destructive: true,
    });
  };

  // Status cell rendering — for the two-row match status bar between
  // the front and back hole strips. Each cell says two things about its hole:
  //
  //   the FILL BAR — who took that hole, in team colors, drawn by the shared
  //     holeFill() the Leaderboard's hole strip uses. On Double Dot a hole
  //     can be split, and the diagonal says how: solid for both dots, half
  //     and half for one each, half against grey for a lone dot, grey when
  //     both were tied away.
  //   the GLYPH — where the match stands after that hole, from the reader's
  //     own team's perspective: ▲N ahead, ▼N behind, AS level.
  //
  // The two are deliberately in different currencies. The bar is about one
  // hole and belongs to a team; the glyph is about the whole match so far and
  // belongs to you, which is why it stays green/red rather than team-colored.
  //
  // WHAT the glyph counts follows the round's scoring type, and comes from
  // the same segmentState() the engine awards points from — holes up on a
  // Match round, the lead on the running total on a Total one. It used to
  // count holes won unconditionally, so a Total round showed a match-play
  // state it wasn't being scored on.
  // The hole-scoring axis is read off `scoredFormat` below rather than from a
  // flag here: the badge names the METHOD a hole was scored by, and since a
  // format can now offer more than one, "was it best ball" is no longer the
  // question — "which of its methods" is.
  const { formOfPlay } = resolveScoring(match);
  // Through settlesOnTotal rather than off formOfPlay: a Double Dot round
  // accrues dots whatever it was saved as, and the glyph below has to count
  // the same currency the engine settles in.
  const totalScored = settlesOnTotal(match, format);
  const perHoleScored = formOfPlay === SCORING_TYPE_POINTS;
  // The format the holes in `result` were ACTUALLY scored under. Anything that
  // reads a hole's numbers has to ask for this rather than the round format: a
  // best-ball override hands back net strokes whatever the format says, and
  // holeFill would read a Double Dot round's net 4 and 5 as "one dot each" —
  // painting every played hole as a split when nothing was split at all.
  const scoredFormat = holeFormatFor(match, format);
  // The same flags the engine scored with, from the same helper — the status
  // strip below counts whatever the round is actually settled on.
  const segOpts = segmentOptsFor({ ...match, hole_points: result?.holePoints }, format);
  // ── Where the group has definitely been ──────────────────────────
  // The furthest hole EVERY player in the match has finished. It is the line
  // the missing-score badge below is drawn against: a hole before it is
  // behind the group, so a gap in it is a skipped player. A hole at or past
  // it is one they are on or have not reached, and a gap there is just a
  // score nobody has typed yet.
  //
  // Every player, not `hr.played` — that one asks whether both SIDES have a
  // number, and on a best-ball hole one player carries their side. Measuring
  // the frontier that way would advance it while the group is still entering
  // the hole they are on, which is the very thing this is here to stop.
  let lastFullHole = -1;
  if (cardPids.length) {
    for (let h = 0; h < 18; h++) {
      if (cardPids.every(pid => getScore(pid, h) > 0)) lastFullHole = h;
    }
  }
  const renderStatusCell = (i) => {
    // Same reasoning as the Leaderboard strip's cell height: the bar has to
    // be tall enough for a split hole's diagonal to read, and it stays that
    // height for every format so the strip never changes shape between rounds.
    const cellH = fit.statusCell, barH = fit.statusBar;
    const colBorder = { borderRight: i % 9 === 8 ? "none" : `1px solid ${BC.bdr}${ALPHA.hair}` };
    const shell = (children) => (
      <div key={i} style={{
        flex: 1, minWidth: 0, height: cellH, ...colBorder,
        display: "flex", flexDirection: "column", justifyContent: "center", gap: 2, padding: "0 3px",
      }}>{children}</div>
    );
    if (!result || !result.holes[i]) return shell(null);
    // Sealed: the bar says who took the hole and the glyph says where the
    // match stands, so both go. The hole strip above still shows which holes
    // this group has posted — that is progress, not the result.
    if (conceal && i >= conceal.through) {
      return shell(
        <div title="Sealed until the reveal" style={{ textAlign: "center", fontSize: FS.small, opacity: 0.4, lineHeight: 1 }}>🔒</div>
      );
    }

    const hr = result.holes[i];
    // ── Somebody got skipped back there ──
    // Only for a hole BEHIND the group (see lastFullHole). It used to be any
    // partially-scored hole that wasn't the active one, which made it fire
    // while the scorer was still typing: enter the first player's score on
    // the hole they are standing on, glance away to a different hole, and
    // that hole — still being worked — was suddenly flagged. It also stuck a
    // permanent warning on any hole ahead of the group that had picked up a
    // stray tap.
    //
    // The evidence that a hole is behind the group is a LATER hole they have
    // finished; a gap in it is then a skipped player worth chasing. Anything
    // at or past the frontier is not yet a gap, just a score nobody has
    // typed. The active hole stays excluded on top of that, for navigating
    // back INTO a gap to fix it — the cell being worked on does not need to
    // warn about itself.
    if (!hr.played) {
      // No `someScored` test any more. It meant the one hole this badge could
      // never flag was a hole the WHOLE group skipped — nobody had a score on
      // it, so it read as a hole nobody had reached, while the group played on
      // three holes past it. `lastFullHole` is the frontier and is what decides
      // "behind" (see lib/cardSigs.missingForCard, fixed the same way): an
      // unscored hole below it is a gap whether one man missed it or four did.
      if (i !== activeHole && i < lastFullHole) {
        return shell(<div title="Missing score" style={{ textAlign: "center", fontSize: FS.small, opacity: 0.55, lineHeight: 1 }}>⚠️</div>);
      }
      return shell(null);
    }

    // ── Past the closeout there is no match left to run ──
    // The 18-hole match ended on the hole segmentState calls `decided.at`,
    // and every hole after it is being played for the two nines, the skins
    // and the total. The running number below would go on climbing anyway —
    // it is what printed ▼10 under a match the chips call 8&6 — so it
    // stops where the match did, which is the rule the Full Scorecard's
    // MATCH row already follows.
    //
    // The hole's own bar stays: somebody still won the hole, and the nines
    // are still being paid on it. The blank under it holds the number's line
    // open, so the bars stay on one line across the strip instead of the
    // cell centring a lone bar half a row lower than its neighbours.
    const decided = result.overall?.decided;
    if (decided && i > decided.at) return shell(
      <>
        <div style={{ height: barH, borderRadius: 3, boxSizing: "border-box", ...holeFill(hr, scoredFormat) }} />
        <div style={{ fontSize: FS.body, lineHeight: 1 }}>&nbsp;</div>
      </>
    );

    // ── The hole it was won on says so ──
    // The running number under every other hole is a state — where the match
    // stood walking off that green. The closing hole's is a RESULT, and the
    // two are not the same number: three up with one to play is a match that
    // is over, and printing "▼3" under it left the strip's own account of the
    // finish disagreeing with the OVERALL chip below it and with the card in
    // the sign-off sheet, both of which read 3&1. The Full Scorecard's MATCH
    // row has always marked this hole (see FullScorecard's clinchHole); this
    // is the same mark on the screen a man is actually standing on.
    //
    // A tinted chip in the winning team's color rather than a bordered box,
    // and at FS.small on the line FS.body already occupied: the cell is 20px
    // tall at the tightest density, so anything that adds height would squeeze
    // the hole bar above it. Team-colored, like every other stated result in
    // this app — the ▲/▼ from the reader's own side is for the running number,
    // and there is no running left here.
    if (decided && i === decided.at) {
      const col = teamColor(decided.margin > 0 ? "A" : "B");
      return shell(
        <>
          <div style={{ height: barH, borderRadius: 3, boxSizing: "border-box", ...holeFill(hr, scoredFormat) }} />
          <div style={{ display: "flex", justifyContent: "center", fontSize: FS.body, lineHeight: 1 }}>
            <span style={{
              fontSize: FS.small, fontWeight: 800, lineHeight: `${FS.body}px`, whiteSpace: "nowrap",
              padding: "0 4px", borderRadius: 4, color: col, background: `${col}${ALPHA.tint}`,
            }}>{statusText(result.overall)}</span>
          </div>
        </>
      );
    }

    const aLead = segmentState(result.holes.slice(0, i + 1), segOpts).margin;
    const fromUserView = userTeam === "A" ? aLead : -aLead;
    // Coloured by the team that's ahead, not by whether that team is yours.
    // The bar directly above this number is painted in team colours — on a
    // Double Dot split hole it's literally half of each — so running the
    // number off a separate good-news/bad-news palette put two greens 2px
    // apart, BC.teamA under BC.green, saying nearly the same thing in two
    // different hues. The ▲/▼ still points from the reader's own side, which
    // is the part of "is this me" that a colour was never needed for.
    const leader = aLead > 0 ? "A" : aLead < 0 ? "B" : null;
    const color = leader ? teamColor(leader) : BC.t3;
    return shell(
      <>
        <div style={{ height: barH, borderRadius: 3, boxSizing: "border-box", ...holeFill(hr, scoredFormat) }} />
        <div style={{ textAlign: "center", fontSize: FS.body, fontWeight: 800, color, lineHeight: 1 }}>
          {fromUserView > 0 ? <>▲{fromUserView}</>
            : fromUserView < 0 ? <>▼{Math.abs(fromUserView)}</>
            // TIED on every format — one word for level wherever this app
            // says it, whatever the currency. See scoring.statusText.
            : <span style={{ fontSize: FS.micro, fontWeight: 700, letterSpacing: 0.5 }}>TIED</span>}
        </div>
      </>
    );
  };

  // Hole-strip cell — geometry and states lifted from MNQ: 32px tall, the
  // completed state a tinted chip with an accent border (not a solid fill),
  // the current hole a solid accent chip with an outline ring. BC keeps one
  // extra state MNQ has no need for — `partial`, for a hole where some but
  // not all four players are in, which matters over 18 holes.
  //
  // The ring on the current hole is an OUTLINE, which means it paints
  // outside the cell's box and takes up no room in the layout — so the
  // strip has to leave it some. It reaches three pixels into what was a
  // two-pixel gap, and what it reached into was the match-status row
  // directly below: the ring around 10 cut through the top of the back-nine
  // status card. Both the ring and that gap now come off HOLE_RING_REACH,
  // so they cannot drift apart again.
  const renderHoleCell = (h) => {
    const cur = h === activeHole;
    const allScored = cardPids.every(pid => getScore(pid, h) > 0);
    const partial = !allScored && cardPids.some(pid => getScore(pid, h) > 0);
    // The current hole wears the hole banner's colours — same fill, same
    // ink, ring included. They are the same claim made twice on one screen,
    // "this is the hole you are on", and saying it in a bright amber chip up
    // here and a deep one down there read as two different states rather
    // than one. Taken from HOLE_BANNER rather than copied off it, so the
    // pair cannot come apart the way it just did.
    const banner = HOLE_BANNER;
    return (
      <button key={h} onClick={() => goToHole(h)} style={{
        flex: 1, height: fit.holeCell, borderRadius: allScored || cur ? 8 : 6,
        border: allScored && !cur ? `1.5px solid ${BC.amber}${ALPHA.line}` : "none",
        background: cur ? banner.fill : allScored ? BC.amber + ALPHA.wash : partial ? BC.amber + ALPHA.wash : BC.card,
        color: cur ? banner.ink : allScored ? BC.amberInk : BC.t3,
        fontSize: fit.holeFont, fontWeight: 700, cursor: "pointer",
        outline: cur ? `${HOLE_RING.width}px solid ${banner.fill}` : "none",
        outlineOffset: HOLE_RING.offset,
      }}>{h + 1}</button>
    );
  };

  /* Which match this screen is pointed at. Two controls, because there are
     two reasons to move:

     PILLS, for the rare format that draws a player into more than one match
     in the SAME round. Labelled with the cup's number for each match, not
     its position in this player's own list — two players in the same match
     have to be looking at the same name for it.

     GROUP SWITCHER, for a director, over every group in every round. A row of
     pills does not survive eight matches, and the thing a director needs to
     find is not a number but a foursome, so it is a button that opens a list
     naming who is in each. It is kept SEPARATE from the pills below because
     it does not get a row of its own on this screen — it is a badge that
     rides on the app header, so the one director on the course does not cost
     every phone that is one 26px of score-button height all round.
     See components/GroupSwitcher. It is built further up, next to `shell`,
     because the empty states need it too.

     The pills do not cross rounds. The switcher does, and it is the only
     thing in the app that does — see "The director's way past it" above. */

  // Gated on `directorSwitching`, NOT on the portal: the slot is null for the
  // first render, and keying off that would flash a row of pills at a
  // director for one frame before the chip took over.
  const matchSelector = directorSwitching ? null : myMatches.length > 1 ? (
    <SegmentedToggle
      variant="pills"
      style={{ marginBottom: 10 }}
      options={myMatches.map((m, i) => [m.id, `Match ${m.matchNumber ?? i + 1}`])}
      value={match.id}
      onChange={switchToMatch}
    />
  ) : null;

  // ── The group picker ─────────────────────────────────────────────────
  // Only on a round whose match spans several tee times — which today is the
  // closing round and nothing else — and only for a director. A player is in
  // exactly one group and needs no control to find it; putting one on every
  // phone would spend a row of score-button height on a question fifteen of
  // the sixteen have already answered by standing where they are standing.
  //
  // A director gets it because the crown's whole purpose is entering scores
  // for a group you are not in (see components/GroupSwitcher), and on a team
  // round that switcher lists ONE match — so without this it can reach round
  // 4 and then not reach anybody in it but the director's own foursome.
  //
  // Labelled by TEE TIME, because that is what a director hunting for a group
  // is holding in their head. A wave with no time set falls back to its
  // position, which is at least in the order they go off.
  //
  // ── The sealed half ──
  // On a concealing round it lists the reader's OWN SIDE's waves and nothing
  // else — `openUnits`, which is `readableUnits` with the other side's tee
  // groups taken out (lib/groups). There is no padlocked pill and no confirm
  // behind one: a control that shows the other team's card when you tap it
  // twice still shows the other team's card. See the note on
  // `sealedToOwnSide`.
  //
  // Which also means the row can drop to one pill, or to none at all, on the
  // closing round — and then it does not render, because a picker offering
  // the group you are already in is a row of height spent on nothing.
  //
  // Wave numbers are read off the FULL draw (`units.indexOf`), not off the
  // filtered row, so the director's own waves keep the numbers the tee sheet
  // gives them rather than being renumbered 1..n by whichever ones survived
  // the filter.
  //
  // A pill rather than a button under the row: this screen is fit to the
  // device (useFitDensity), so a control of its own would come out of the
  // score buttons' height for a question asked once a year.
  const groupPicker = isDirector && openUnits.length > 1 ? (() => {
    const times = teeTimes;
    return (
      <SegmentedToggle
        variant="pills"
        style={{ marginBottom: 10 }}
        options={openUnits.map((u) => [
          u.key,
          u.groupIdx == null ? "Ungrouped" : (stripAMPM(times[u.groupIdx]) || `Wave ${units.indexOf(u) + 1}`),
        ])}
        value={unit?.key ?? openUnits[0].key}
        onChange={switchToUnit}
      />
    );
  })() : null;

  // ── The off-round banner ─────────────────────────────────────────────
  // The loudest of the three tells, and the only one that costs this screen
  // any height — which it is worth, because it is the one in the eyeline of
  // somebody typing. It renders ONLY when the screen is off the live round,
  // so a director working the round everybody is playing pays nothing for it
  // and sees exactly what they saw before this existed.
  //
  // The row says which state the screen is in and carries both moves a
  // director can want from it, as two separate hit targets:
  //
  //   the TEXT, left — back to the round the tournament is on. Somebody who
  //     opened Round 1 to fix one hole should not have to find the crown again
  //     to leave. When there is no live round to return to it is a plain span
  //     rather than a control that looks like it goes somewhere and does
  //     nothing.
  //   the BUTTON, right — the safety catch. Off, it reads Edit and arms the
  //     match; on, it reads Done and drops the arming. Tapping a score while
  //     it is off asks the same question, so this is the deliberate way in
  //     rather than the only one.
  //
  // Two buttons rather than one row that does both, because a nested button is
  // not a thing, and because "leave" and "start editing" are opposite enough
  // that sharing a hit target would be its own accident.
  const offRoundBanner = offRound ? (() => {
    const canReturn = currentRound != null;
    const state = LOCK_STATE_LABEL[roundLockState(roundLocks, match.round)];
    // Read-only is the resting state and it is stated in grey; armed is the
    // exception and it is the only one that gets the warn colour. The two must
    // not look alike at a glance — that glance is the whole feature.
    const tone = editLocked ? BC.t2 : BC.warn;
    return (
      <div style={{
        display: "flex", alignItems: "center", gap: 6, width: "100%",
        marginBottom: 8, padding: "5px 6px 5px 10px", borderRadius: 8, flexShrink: 0,
        background: editLocked ? BC.card : `${BC.warn}${ALPHA.wash}`,
        border: `1px solid ${editLocked ? `${BC.bdr}${ALPHA.line}` : `${BC.warn}${ALPHA.line}`}`,
        fontFamily: FONT,
      }}>
        <span aria-hidden="true" style={{ fontSize: FS.small, lineHeight: 1 }}>
          {editLocked ? "🔒" : "⚠️"}
        </span>
        {(() => {
          const inner = (
            <>
              <span style={{ display: "block", fontSize: FS.small, fontWeight: 800, letterSpacing: 0.5, color: tone }}>
                {editLocked ? `ROUND ${match.round} — ${state} · READ-ONLY` : `EDITING ROUND ${match.round} — ${state}`}
              </span>
              <span style={{ display: "block", fontSize: FS.label, color: BC.t3, lineHeight: 1.35 }}>
                {editLocked
                  ? (canReturn ? `Not the live round. Tap for Round ${currentRound}.` : "The event is over.")
                  : (canReturn
                    ? `Changes post straight away. Tap for Round ${currentRound}.`
                    : "Changes post straight away and move the final result.")}
              </span>
            </>
          );
          return canReturn ? (
            <button
              onClick={() => { setPickedRound(null); setActiveMatchId(null); }}
              style={{
                minWidth: 0, flex: 1, textAlign: "left", padding: "2px 0",
                background: "transparent", border: "none", cursor: "pointer", fontFamily: FONT,
              }}>
              {inner}
            </button>
          ) : (
            <span style={{ minWidth: 0, flex: 1 }}>{inner}</span>
          );
        })()}
        <button
          onClick={async () => {
            if (!editLocked) { setArmedMatchId(null); return; }
            const ok = await confirm({
              eyebrow: `Round ${match.round} · ${state}`,
              title: "Edit scores in a closed round?",
              message: [
                "Anything you change posts immediately and moves the leaderboard. The players in this match are not asked.",
                "",
                "Editing stays on for this group until you tap Done or leave it.",
              ].join("\n"),
              confirmLabel: "Edit scores",
              destructive: true,
            });
            if (ok) setArmedMatchId(match.id);
          }}
          style={{
            flexShrink: 0, padding: "6px 10px", borderRadius: 6, cursor: "pointer", fontFamily: FONT,
            fontSize: FS.label, fontWeight: 800, letterSpacing: 0.5,
            background: editLocked ? BC.inp : `${BC.warn}${ALPHA.line}`,
            border: `1px solid ${editLocked ? BC.bdr : BC.warn}`,
            color: editLocked ? BC.t2 : BC.warn,
          }}>
          {editLocked ? "Edit" : "Done"}
        </button>
      </div>
    );
  })() : null;

  // ── There is no sealed-round banner ──────────────────────────────
  // There was one, and it went through three shapes: three lines, then two,
  // then one reading "SEALED ROUND — keep posting scores". It is gone.
  //
  // The screen was already saying it, to everybody who can see this screen:
  // the match state reads 🔒 SEALED (see matchBar), every hole that has not
  // been turned over carries its own padlock, and the score buttons go on
  // taking scores throughout — which is the whole content of "keep posting
  // scores", demonstrated rather than announced. The banner spent a row of
  // the tightest vertical budget in the app (see useFitDensity) restating
  // two of those. A director additionally gets a padlock per wave in the
  // group picker, but that row is his alone and was never what this was for.
  //
  // The worry it was built against is worth naming so nobody re-derives it:
  // "a strip full of padlocks reads as an app that has broken". A padlock is
  // a deliberate icon, and the round it appears on is the one round of the
  // year the whole field has been told about in advance. It did not need a
  // caption.

  // ── The Nassau status row — front nine, overall, back nine ────────
  // The two strips above keep their existing job unchanged: a per-hole
  // result and, under it, the RUNNING 18-HOLE match. Neither says anything
  // about the front or back nine on their own — a Nassau round settles
  // three matches, and this row is the only place all three are named.
  //
  // OVERALL is never hidden — even on a points round with no 18-hole pot,
  // the 18-hole margin behind it is real, and both this row and the
  // Leaderboard's collapsed match card show it unconditionally. FRONT and
  // BACK come and go with nassauSegmentVisibility, the same call the
  // Leaderboard's own collapsed row makes, so a nine can never read as a
  // match on one screen and not the other.
  //
  // The pill styling — dashed edge while live, solid and tinted the moment
  // a segment settles — is lifted from the Leaderboard's SegmentPill. The
  // WORDS are this screen's own: "3 UP" / "2&1" / "TIED" rather than a
  // banked point total, because a SegmentPill answers "what did this segment
  // pay out" and this row answers "did I win it" — the question that matters
  // mid-round, from the reader's own side.
  //
  // And the tint is how it answers. A settled pill is filled and lettered in
  // the winning team's colour, so "WON" and "LOST" in front of the margin
  // were saying a second time what the pill was already saying — on the one
  // row of this screen where width is the binding constraint. See
  // scoring.verdictText, which dropped them.
  //
  // Hidden while sealed, same as the running match under each hole: this
  // IS the match state, said louder, and the padlock on the match state
  // above is what says nobody is seeing it.
  //
  // The words are scoring.verdictText — said from the reader's own side,
  // which is what "did I win it" needs and what `statusText` is not.
  const segVerdict = (st) => verdictText(st, userTeam);
  // ── The badge row, and who it could honestly speak for ───────────
  // One row, one match. On a boxed screen there are two, and a row that
  // showed either one of them would be a front-nine verdict sitting under a
  // hole strip with no way to say whose it is. Each box carries its own
  // FRONT and BACK instead (components/MatchStatusBar), so the row is not
  // withheld here — it has moved.
  const nassauBadges = (result && !conceal && !boxed) ? (() => {
    const { showFront, showBack } = nassauSegmentVisibility(match, result.holePoints);
    const segs = [
      showFront ? { key: "f", label: "FRONT", st: result.front } : null,
      { key: "o", label: "OVERALL", st: result.overall },
      showBack ? { key: "b", label: "BACK", st: result.back } : null,
    ].filter(Boolean);
    return (
      // Sized to content, not forced into equal thirds — "OVERALL" carries
      // the longest label, and splitting the row three ways evenly clipped
      // it: `flex: 1` on this component's first landing squeezed the value
      // down to an ellipsis behind a shared "OVERALL". `justify-content`
      // keeps front/overall/back in their established left/middle/right
      // order without asking any of them to be a width they don't need.
      // The row has slack in it now that the verdict words are gone; the
      // sizing stays, because a points round's "+12.5" can still be wide.
      <div style={{ display: "flex", gap: 5, marginBottom: fit.stack, flexShrink: 0, justifyContent: segs.length > 1 ? "space-between" : "center" }}>
        {segs.map((seg) => {
          const settled = seg.st.complete;
          const win = seg.st.winner;
          const leader = segmentLeader(seg.st);
          const color = leader ? teamColor(leader) : (seg.st.played ? BC.t2 : BC.t3);
          return (
            <div key={seg.key} style={{
              flex: "0 0 auto", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
              height: 26, borderRadius: 13, padding: "0 8px", overflow: "hidden", fontFamily: FONT,
              background: settled && win ? `${color}${ALPHA.tint}` : BC.card,
              border: `1px ${settled ? "solid" : "dashed"} ${settled ? (win ? `${color}${ALPHA.line}` : `${BC.bdr}${ALPHA.line}`) : `${BC.bdr}${ALPHA.line}`}`,
            }}>
              <span style={{ fontSize: FS.micro, fontWeight: 800, letterSpacing: 0.6, color: BC.t3, flexShrink: 0, whiteSpace: "nowrap" }}>
                {seg.label}
              </span>
              <span style={{
                fontSize: FS.small, fontWeight: 800, lineHeight: 1, whiteSpace: "nowrap",
                overflow: "hidden", textOverflow: "ellipsis",
                color: settled ? (win == null ? BC.t2 : color) : (seg.st.played ? color : BC.t3),
              }}>
                {segVerdict(seg.st)}
              </span>
            </div>
          );
        })}
      </div>
    );
  })() : null;

  // ── Signed: the card replaces the scoring screen ──
  // Not a banner over the score buttons — the buttons are gone, because a
  // signed card has no scores left to enter and the screen's whole budget
  // (see useFitDensity) is better spent showing the card that was signed.
  if (signed) return shell(
    <>
      {offRoundBanner}
      {matchSelector}
      {groupPicker}
      <SignedCardPanel
        card={card} match={match} sig={sig} result={result} format={format}
        holePars={holePars} holeHcps={holeHcps} course={course}
        tPlayers={tPlayers} getScore={getScore} viewer={userTeam}
        userPid={userPid} notify={notify} isDirector={isDirector}
        conceal={conceal} ownSideOnly={ownSideOnly} waves={cardWaves}
        foursome={foursomeCard}
        onAttest={() => onAttestCard(card, userPid)}
        onUnsign={() => onUnsignCard(card)}
      />
    </>,
    // The panel scrolls the scorecard itself and pins the attest row under
    // it. Both need the shell to have been sized to the VIEW — see the note
    // on ownScroll above the shell.
    { ownScroll: true },
  );

  // ── One score card ───────────────────────────────────────────────
  // Taken out of the stack below and given the MATCH it belongs to, because
  // a boxed screen draws two matches and every number on a card — the team
  // handicap, the allowance, the stroke dots, the running net — comes from
  // its own match's result. Read off the screen's single `result`, the second
  // box would print the first match's strokes under the second match's names.
  const renderScoreCard = (pids, m, mResult) => {
    // Straight off the result the leaderboard is computed with
    // (computeMatchResult exposes them), so the dots on this screen and the
    // strokes in the leaderboard math can never diverge — one allocation, one
    // source. Per match, because on a boxed screen there are two of them.
    const mStrokes = mResult?.strokeMaps || {};
          const team = m.teamA.includes(pids[0]) ? "A" : "B";
          const cur = cardScore(pids, activeHole);
          const strokes = mStrokes[pids[0]]?.[activeHole] || 0;
          // CH for display — per-player tee assignment overrides round default,
          // matching the strokeMaps memo above and computeMatchResult. Fetched
          // per pid even on a shared card: the tooltip below names each
          // partner's own Course Handicap alongside the team's summed figure.
          const fullCHs = pids.map(pid => getRoundCH({
            roundLocks, round: m.round, pid, players: tPlayers,
            course, chOverrides: hcpOverrides, teeAssignments, roundTee,
          }));

          let ch, chTitle, reduced;
          if (pids.length > 1) {
            // A side that plays one ball has one handicap: computeMatchResult's
            // own sum-then-round figure (scoring.js "Shared-ball team
            // handicaps"), never either partner's individually-rounded
            // playingCH. exactCH is the unrounded per-player share that sum
            // was taken from — dividing it back by each partner's own raw CH
            // reads off the allowance percentage that was actually applied,
            // without re-deriving the low/high split here.
            ch = mResult?.teamCH?.[team] ?? 0;
            reduced = true;
            const exactCH = mResult?.exactCH || {};
            const terms = pids.map((pid, i) => {
              const full = fullCHs[i];
              const pct = full > 0 ? Math.round(((exactCH[pid] ?? 0) / full) * 100) : 0;
              return `${pct}% of ${full}`;
            }).join(" + ");
            chTitle = `Team playing handicap ${ch} — ${terms}`;
          } else {
            // Show the number the dots were actually allocated from. On a
            // round with a handicap allowance that is the reduced PLAYING
            // handicap, not the full Course Handicap — printing the full
            // figure beside three-quarters of the dots is how a player
            // concludes the app has shorted them. The full CH stays
            // available on the tooltip.
            const fullCH = fullCHs[0];
            const playingCH = mResult?.playingCH?.[pids[0]];
            ch = playingCH ?? fullCH;
            reduced = playingCH != null && playingCH !== fullCH;
            chTitle = reduced
              ? `Playing handicap ${ch} — ${describeAllowance(mResult?.allowance)} allowance off a Course Handicap of ${fullCH}`
              : `Course Handicap ${ch}`;
          }
          // Running net to par thru holes scored — one shared line for a
          // shared-ball side, off the side's own ball and the team stroke map
          // (see cardScore), which is what the engine scored the hole on.
          let netToPar = 0, thru = 0;
          for (let h = 0; h < 18; h++) {
            const s = cardScore(pids, h);
            if (s > 0) {
              const st = mStrokes[pids[0]]?.[h] || 0;
              netToPar += (s - st) - holePars[h];
              thru = h + 1;
            }
          }

          return (
            <div key={pids.join("_")} style={{
              // Inside a match box the border and the fill belong to the BOX —
              // a card drawn on a card is a second edge saying the same thing,
              // and the inner one would be cutting between two men the outer
              // one just joined.
              background: boxed ? "transparent" : BC.card,
              borderRadius: boxed ? 0 : 10, padding: fit.cardPad,
              flex: "1 1 0", minHeight: 0, maxHeight: fit.cardMax, display: "flex", flexDirection: "column",
              border: boxed ? "none" : `1px solid ${BC.bdr}`,
              // `maxHeight` is a cap, not a guarantee — the score row under it
              // has a hard CSS `minHeight` floor (fit.btnMin), so on a device
              // where the room above these cards (banners, the hole strips,
              // the format badge) leaves less than four cards' worth of
              // `cardMax` to divide, the button row refuses to shrink to fit
              // and the card's own content grows past the box its rounded
              // corners are drawn on. With no clip that excess doesn't stay
              // inside — it paints straight through the border into whatever
              // card comes next, which read as the score buttons spilling out
              // of their row. Clipping here is what makes `maxHeight` actually
              // a ceiling instead of a suggestion.
              overflow: "hidden",
            }}>
              {/* Header row — name(s) + (CH) + stroke dots clustered tight on
                  the LEFT, so the handicap context reads as attached to the
                  player(s) it describes, and the running Net pushed to the far
                  RIGHT of the same row. The Net used to sit on a line of its
                  own beneath; folding it up here buys back a row per card,
                  which over four cards is most of the difference between the
                  scoring screen fitting a phone and having to be scrolled. */}
              <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 3, minWidth: 0, flexShrink: 0 }}>
                <span style={{ fontSize: FS.body, fontWeight: 700, color: BC.t1, lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, flexShrink: 1 }}>
                  {pids.map((pid, i) => (
                    <span key={pid}>
                      {i > 0 && " / "}
                      {tPlayers.find(t => t.player_id === pid)?.name || pid}
                    </span>
                  ))}
                </span>
                <span title={chTitle} style={{ fontSize: FS.small, fontWeight: 700, color: BC.hcpBlue, flexShrink: 0 }}>
                  ({ch}{reduced ? "*" : ""})
                </span>
                {strokes > 0 && (
                  <span style={{ color: BC.hcpBlue, fontSize: FS.small, letterSpacing: 1, flexShrink: 0, lineHeight: 1 }}>
                    {"●".repeat(strokes)}
                  </span>
                )}
                {thru > 0 && (
                  <span style={{ marginLeft: "auto", paddingLeft: 8, fontSize: FS.label, color: BC.t3, lineHeight: 1.1, whiteSpace: "nowrap", flexShrink: 0 }}>
                    Net <strong style={{ color: netToPar < 0 ? BC.danger : netToPar === 0 ? BC.t3 : BC.t1, fontWeight: 700 }}>
                      {fmtScore(netToPar)}
                    </strong> thru {thru}
                  </span>
                )}
              </div>
              {/* Takes the card's remaining height, so the tap targets are
                  as big as the device allows rather than a fixed 44. */}
              <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex" }}>
                <ScoreButtonRow
                  par={par} score={cur} onScore={(v) => onTapScore(pids, v)}
                  fill minHeight={fit.btnMin} fontSize={fit.btnFont} labels={fit.labels}
                />
              </div>
            </div>
          );
  };

  return shell(
    <>
      {offRoundBanner}
      {matchSelector}
      {groupPicker}

      {/* Front 9 — hole strip + status row.
          The status row is the running match state under each hole —
          ▲/▼N off the reader's own side, computed over the WHOLE match. On
          a team round that "match" is the entire side across every tee
          time, so the number under hole 3 would be a running score for
          holes this foursome never played, off men who aren't on this
          screen — and it would be printing the very result the Final
          Countdown exists to hold back until the room is together. So a
          team round gets the hole strip (this group's own progress) and
          nothing more; see `teamRound` above for the same reasoning that
          drops the sign-card ritual. */}
      <div style={{ display: "flex", gap: 3, marginBottom: holeStatus ? HOLE_RING_REACH + 1 : Math.max(fit.stack, HOLE_RING_REACH + 1), flexShrink: 0 }}>
        {Array.from({ length: 9 }, (_, i) => renderHoleCell(i))}
      </div>
      {/* The one gap the ring reaches UP into: the back-nine strip follows
          this row, so on the densest phones — where fit.stack is 3 — the
          ring around 10 would rest on this card's border. */}
      {holeStatus && (
        <div style={{ display: "flex", marginBottom: Math.max(fit.stack, HOLE_RING_REACH + 1), flexShrink: 0, background: BC.card, border: `1px solid ${BC.bdr}${ALPHA.line}`, borderRadius: 8, padding: `${fit.statusPad}px 0`, alignItems: "center" }}>
          {Array.from({ length: 9 }, (_, i) => renderStatusCell(i))}
        </div>
      )}

      {/* Back 9 — hole strip + status row. */}
      <div style={{ display: "flex", gap: 3, marginBottom: holeStatus ? HOLE_RING_REACH + 1 : fit.stack, flexShrink: 0 }}>
        {Array.from({ length: 9 }, (_, i) => renderHoleCell(i + 9))}
      </div>
      {holeStatus && (
        <div style={{ display: "flex", marginBottom: fit.stack, flexShrink: 0, background: BC.card, border: `1px solid ${BC.bdr}${ALPHA.line}`, borderRadius: 8, padding: `${fit.statusPad}px 0`, alignItems: "center" }}>
          {Array.from({ length: 9 }, (_, i) => renderStatusCell(i + 9))}
        </div>
      )}

      {nassauBadges}

      {/* Full Scorecard — sits ABOVE the hole banner (MNQ's placement) so
          it's reachable without scrolling past four player cards. Slim
          bar styling keeps the vertical cost near zero.

          It is also the sign entry point. Once every player in the match has
          all eighteen, this same button promotes to the amber "Complete —
          Sign Card" CTA and opens the sign sheet instead of the read-only
          scorecard. One button doing two jobs is deliberate: a second,
          permanent Sign button would cost the score buttons a row for the
          entire round to be tappable at the end of it, which is the exact
          trade the Finalize card lost. */}
      <button onClick={() => (canSign ? setShowSign(true) : setShowScorecard(true))} style={{
        width: "100%", padding: canSign ? "9px 0" : fit.scorecardPad, borderRadius: 8,
        marginBottom: fit.stack, cursor: "pointer", flexShrink: 0, fontFamily: FONT,
        background: canSign ? BC.amberGlow : BC.card,
        // A card-coloured bar with a neutral edge sat flat against the strips
        // above it and read as a caption. It keeps its footprint — a hint of
        // the accent on the edge, full-strength ink, and a shadow to lift it
        // off the background is enough to read as something to tap.
        border: `1px solid ${canSign ? BC.amber + ALPHA.line : BC.amber + ALPHA.hair}`,
        boxShadow: `0 1px 2px ${SHADOW}`,
        color: canSign ? BC.amberInk : BC.t1,
        fontSize: canSign ? FS.body : FS.small,
        fontWeight: canSign ? 800 : 700, letterSpacing: 0.5,
      }}>
        {canSign ? "Complete — Sign Card" : "Full Scorecard"}
      </button>

      {/* Why the button hasn't promoted — but only for holes the group has
          actually played (lib/cardSigs missingForCard). A hole nobody has
          posted is a hole ahead of them, not a gap behind them, so this
          stays quiet through a normal round and speaks up when somebody has
          genuinely been skipped. The "has anyone started" guard this used to
          carry is now implied: with no played holes there is nothing to
          report. */}
      {missingCard.length > 0 && (
        <MissingCardNote
          missing={missingCard}
          skipped={skipped}
          nameOf={(pid) => tPlayers.find(p => p.player_id === pid)?.name || pid}
        />
      )}

      {/* And the other reason it hasn't promoted: the card IS complete, but
          this reader is not in the match, so it is not theirs to sign. See
          CardSignerNote — without it the eighteenth score lands and the
          screen says nothing at all. */}
      {complete && !canSign && <CardSignerNote />}

      <HoleNavigator hole={activeHole} par={par} hcp={hcp} onGo={goToHole} sizes={fit.nav} />

      {/* Format / round badge — small sticker between banner and player cards.
          Tells the user what scoring format their entries are being judged
          against. Useful since this app supports multiple formats per round. */}
      <div style={{ fontSize: FS.label, color: BC.t3, fontWeight: 700, letterSpacing: 1, padding: "2px 4px", marginBottom: fit.stack, flexShrink: 0, display: fit.badge ? "block" : "none" }}>
        {(FORMATS.find(f => f.id === format)?.label || "MATCH PLAY").toUpperCase()}
        {" · "}
        {/* A best-ball override changes what the format's name means, so it is
            named FIRST when it applies — the row then reads in the order the
            round is actually scored: how a hole is made, then how it settles.
            The status strip above is counting whichever this says. */}
        {scoredFormat !== format && HOLE_METHOD_LABELS[scoredFormat]
          ? `${HOLE_METHOD_LABELS[scoredFormat].toUpperCase()} · ` : ""}
        {perHoleScored ? `${result?.holePoints ? (activeHole < 9 ? result.holePoints.front : result.holePoints.back) : "?"} PT HOLE`
          : totalScored ? `TOTAL ${totalUnit(scoredFormat).toUpperCase()}`
          : "MATCH PLAY"}
        {" · ROUND "}{match.round}
        {/* Which match of the week this is. Numbered across the whole
            schedule, so it is the one label that identifies this match
            without naming the players. */}
        {match.matchNumber ? ` · MATCH ${match.matchNumber}` : ""}
        {/* On Team Best Ball the badge is incomplete without the count: this
            card is worth posting because it might be one of the six that
            count, and how many that is can change hole to hole. Read off the
            result so it can't disagree with what the strip above is showing. */}
        {result?.counting && ` · BEST ${result.counting[activeHole]}`}
      </div>

      {/* No CTP row rides above the players on a par 3. The prompt that
          fires once the hole is scored asks the question and shows the
          standing distance, so a second copy of it here only bought a row —
          and on a par 3 that row pushed the last player's score buttons
          down behind the tab bar. The prompt is the whole story. */}

      {/* Player score cards — 4 stacked, T1 above dashed divider, T2 below.
          Each shows one header row — name, (CH), stroke dots on the left,
          "Net ±X thru N" right-aligned — then a row of par-relative score
          buttons. Tap a saved score again to clear.
          On a shared-ball format (scramble, pinehurst) each SIDE gets one
          card instead of one per player — the side plays one ball, so it
          gets one input, joined names, and the team's summed-then-rounded
          handicap. See onTapScore for the write side of this. */}
      <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", gap: fit.cardGap }}>
        {unitMatches.map((m) => {
          const mResult = results.get(m.id) || null;
          const { a: aCards, b: bCards } = cardsForMatch(m);
          // The dashed rule separates two SIDES, and it is what a screen uses
          // when it has nothing better. Boxed, the border around the match
          // says who is playing whom already, and a rule inside it would be
          // cutting between the two men it just joined. A Team Best Ball wave
          // is all one side, so there is nothing to separate there either.
          const rows = (!boxed && aCards.length && bCards.length)
            ? [...aCards, "DIVIDER", ...bCards]
            : [...aCards, ...bCards];
          const cards = rows.map((pids) => (pids === "DIVIDER"
            ? <div key="div" style={{ borderTop: `1px dashed ${BC.bdr}`, flexShrink: 0, margin: `${fit.cardGap}px 0` }} />
            : renderScoreCard(pids, m, mResult)));
          if (!boxed) return <Fragment key={m.id}>{cards}</Fragment>;
          const bar = matchBar(m, mResult);
          const edge = bar.leader ? `${teamColor(bar.leader)}${bar.settled ? ALPHA.line : ALPHA.hair}` : BC.bdr;
          return (
            <div key={m.id} style={{
              flex: "1 1 0", minHeight: 0,
              // The bar, two cards and the gaps around them — the same ceiling
              // the bare cards have, so two boxes divide the room four cards
              // used to and the tap targets do not change size.
              maxHeight: MATCH_BAR_H + fit.cardMax * 2 + fit.cardGap * 3,
              display: "flex", flexDirection: "column", overflow: "hidden",
              background: BC.card, borderRadius: 10, border: `1px solid ${edge}`,
            }}>
              <MatchStatusBar {...bar} />
              <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", gap: fit.cardGap, padding: `${fit.cardGap}px 0` }}>
                {cards}
              </div>
            </div>
          );
        })}
      </div>

      {/* The sign sheet — the card in full, then one button. Handed the
          same resolved pieces the scorecard modal below gets, so what a
          player signs is exactly what they have been looking at. */}
      {showSign && (
        <SignCardSheet
          cards={unitMatches.map(m => ({ key: m.id, match: m, result: results.get(m.id) }))}
          /* What he is putting his name to, once there is more than one card
             in front of him. `match` is the reader's own — that has not moved
             and is what onSign writes — but the button can no longer point at
             it by saying "the card". See the note on it in CardSignature. */
          /* "vs", not "v". The app letters its buttons in caps, and "AARON J
             V DAVE S" puts a lone V hard against a last initial — it reads as
             a second one. Two letters cost nothing on a 480px sheet. */
          signLabel={boxed ? `Sign ${sideName(match, "A")} vs ${sideName(match, "B")}` : "Sign Card"}
          format={format}
          holePars={holePars} holeHcps={holeHcps} course={course}
          tPlayers={tPlayers} getScore={getScore} viewer={userTeam}
          conceal={conceal} ownSideOnly={ownSideOnly} waves={cardWaves}
          foursome={foursomeCard}
          onClose={() => setShowSign(false)}
          onSign={async () => {
            const res = await onSignCard(card, userPid);
            if (res) {
              setShowSign(false);
              notify("Card signed — waiting on the others to attest", "success");
            } else {
              notify("Could not sign the card — try again", "error");
            }
          }}
        />
      )}

      {/* Scorecard modal — the MNQ-framed card (components/FullScorecard),
          not the Leaderboard's team-only grid: this one is opened by a
          player mid-round, so it shows the four GROSS lines in golf
          notation with their stroke dots, then how the side's number was
          made from them.

          ── One card a MATCH, not one card a screen ────────────────
          A singles foursome is two matches (see `unitMatches`), and a card
          is a match: the hole-won marks, the running line and the nine
          results all compare ONE pair. Handed four rows it would draw
          Aaron against Shaun, who never played each other.

          So the popup stacks a card per match, in the same tee order the
          boxes behind it are in. FullScorecard already heads itself with
          the two sides' names and the match's status, so each card says
          whose it is without anything here labelling it — which is also why
          the popup's own title drops the match number when there are two:
          it could only ever name one of them.

          The title said SCORECARD before the round, on a popup opened by a
          button reading Full Scorecard, above a card. Three times, and the
          only part of it a reader could not already see was WHICH round and
          which match — so that is all it says now. */}
      {showScorecard && (
        <Popup onClose={() => setShowScorecard(false)} maxWidth={480} padding={0} outerPadding={12}
          innerStyle={{ background: BC.card, border: `1px solid ${BC.amber}${ALPHA.line}`, borderRadius: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: `1px solid ${BC.bdr}` }}>
            <div style={{ fontSize: FS.small, fontWeight: 800, color: BC.amberInk, letterSpacing: 1 }}>
              RD {match.round}
              {!boxed && match.matchNumber ? ` · MATCH ${match.matchNumber}` : ""}
            </div>
            <button onClick={() => setShowScorecard(false)} style={{
              background: "transparent", border: "none", color: BC.t2, fontSize: FS.title, cursor: "pointer", padding: "0 4px",
            }}>×</button>
          </div>
          <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 14 }}>
            {unitMatches.map((m, i) => (
              <div key={m.id} style={i > 0 ? { borderTop: `1px solid ${BC.bdr}`, paddingTop: 14 } : undefined}>
                <FullScorecard
                  match={m} result={results.get(m.id)} format={format}
                  holePars={holePars} holeHcps={holeHcps} course={course}
                  tPlayers={tPlayers} getScore={getScore}
                  viewer={userTeam} conceal={conceal} ownSideOnly={ownSideOnly}
                  waves={cardWaves} foursome={foursomeCard}
                />
              </div>
            ))}
          </div>
          <button onClick={() => setShowScorecard(false)} style={{
            display: "block", width: "calc(100% - 24px)", margin: "0 auto 12px",
            padding: "10px 0", background: BC.inp, border: `1px solid ${BC.bdr}`,
            borderRadius: 8, color: BC.t2, fontSize: FS.body, fontWeight: 600,
            cursor: "pointer", letterSpacing: 0.4,
          }}>
            Close
          </button>
        </Popup>
      )}

      {/* Closest-to-the-pin — opens itself when this group finishes a par 3
          (see maybePromptCtp) and on demand from the chip above. The four
          names offered are this match's players; a group can only ever tag
          one of its own. */}
      {ctpPrompt != null && (() => {
        const rec = ctpFor(ctpPrompt);
        return (
          <CtpPrompt
            holeNumber={ctpPrompt + 1}
            players={cardPids.map(pid => tPlayers.find(p => p.player_id === pid) || { player_id: pid, name: pid })}
            teams={teams}
            leader={rec}
            leaderName={rec?.player_id ? (tPlayers.find(p => p.player_id === rec.player_id)?.name || "") : ""}
            outOfOrder={rec ? tagAheadOfPlay({
              leaderOrder: rec.tagged_group_order,
              leaderKey: rec.tagged_group_key,
              myOrder: myGroupIdx,
              myKey: myGroupKey,
            }) : null}
            /* Both tee orders, so the prompt can offer a TIE to the group
               that played the hole first — which is the rule lib/ctp settles
               the pin by. Offering a tag the board would then refuse is how
               the two used to disagree. */
            leaderOrder={rec?.tagged_group_order ?? null}
            myOrder={myGroupIdx}
            onSave={saveCtp}
            onPass={confirmCtp}
            onClose={() => setCtpPrompt(null)}
          />
        );
      })()}

      {/* The money-hole heads-up, raised by maybePromptMoneyHole when this
          group finishes the hole before it. The stroke each man gets there is
          off lib/betting's OWN maps rather than the match's `strokeMaps`:
          those are the match's allocation, which on most formats is relative
          to the low ball, and the money hole is played on full course
          handicap like the net skins are. A number from the wrong allocation
          on a tee is worse than no number. */}
      {moneyHolePrompt && (() => {
        const maps = strokeMapsFor({
          round: match.round, field: moneyHoleField,
          tPlayers, tRounds, courses, roundLocks, hcpOverrides, teeAssignments,
        });
        return (
          <MoneyHolePrompt
            hole={moneyHoleNum}
            par={holePars[moneyHoleIdx]}
            share={moneyHoleRoundList.length ? moneyHolePot / moneyHoleRoundList.length : 0}
            rows={cardPids.map(pid => {
              const p = tPlayers.find(x => x.player_id === pid);
              return {
                pid, name: p?.name || pid, team: p?.team,
                in: moneyHoleFieldIds.has(pid),
                strokes: maps[pid]?.[moneyHoleIdx] || 0,
              };
            })}
            onClose={() => setMoneyHolePrompt(false)}
          />
        );
      })()}

      {/* The turn card, raised by the effect above when this group reaches
          the 10th with the front nine in. One section per MATCH — headed by
          the same bar the score cards behind it are, because the turn is when
          the front nine settles and that is the one moment the match state is
          the reason anybody is reading the numbers rather than a distraction
          from them. `turnBars` is what withholds it on a sealed or team
          round; see components/TurnCard.

          The rows inside a section come off the same `cardsForMatch` the
          score buttons do, so a scramble side is the one line it is on the
          screen behind this, and the gross is `cardScore` — the ball the side
          actually posted, which is what the engine scored the hole on. */}
      {turnCard && (
        <TurnCard
          pars={holePars.slice(0, 9)}
          sections={unitMatches.map(m => {
            const { a, b } = cardsForMatch(m);
            return {
              key: m.id,
              bar: turnBars ? matchBar(m, results.get(m.id)) : null,
              rows: [...a, ...b].map(pids => ({
                key: pids.join("_"),
                names: pids.map(pid => tPlayers.find(p => p.player_id === pid)?.name || pid),
                scores: Array.from({ length: 9 }, (_, h) => cardScore(pids, h)),
              })),
            };
          })}
          onJump={goToHole}
          onClose={() => setTurnCard(false)}
        />
      )}
    </>
  );
  // The auto-advance toast ("✓ Hole 4 saved — advancing…"), which also
  // carries the round strip's explanations, is rendered by `shell` above so
  // every branch of this view gets it.
}
