// ══════════════════════════════════════════════════════════════════
//  functions/index.js — push notifications for The Bourbon Cup
// ══════════════════════════════════════════════════════════════════
//
// Ported from the MnQ golf league app's Cloud Functions, which have run a
// season of this. Three Firestore triggers and one callable:
//
//   onCardSigned    → "Time to attest your card"   (to the non-signers)
//   onCardAttested  → "Your card is final"         (to the whole match)
//   onRoundFinal    → "Round N is final"           (to everyone)
//   sendTestPush    → callable, from the Notifications page
//
// Deploy:  firebase deploy --only functions
// (from the repo root; firebase.json points the "functions" source here.)
//
// ── Why onDocumentWritten everywhere ────────────────────────────────
// It is the only trigger that hands you BOTH the before and after state,
// which is what makes transition detection possible: fire when `attested`
// goes false→true, not on every save of an already-attested card. Without
// that, one director editing a settled round re-notifies the whole field.
//
// ── Editions ────────────────────────────────────────────────────────
// Unlike MnQ, which has one league and hardcodes its id, this app runs
// several editions side by side in one project (bc_2025, bc_2026, …). So
// nothing here hardcodes a tournament: every trigger reads `tournament_id`
// off the document that fired it and scopes its own lookups to that. A
// notification about a card in bc_2026 can never be addressed using
// bc_2025's roster.
//
// Push TOKENS are the deliberate exception — they are keyed by player and
// device, not by edition, because a phone's subscription is not a property
// of a tournament year. See src/lib/notifications.js.
//
// ── Message format ──────────────────────────────────────────────────
// THE DATA BLOCK IS CANONICAL. Title and body ride in it and the service
// worker renders them (see public/firebase-messaging-sw.js for why: it is the
// one format that lets the worker decide about badges and tap targets, and it
// is the most reliable delivery to an installed iOS PWA).
//
// It used to be data-only, full stop, and that was right while the web was the
// only thing receiving. The store builds have no service worker, so nothing
// renders a data message for them — see the note at messaging.send, where the
// APNs and Android blocks are added without a top-level `notification` that
// would double up on the web.

const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { setGlobalOptions } = require("firebase-functions/v2");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const logger = require("firebase-functions/logger");
const { ctpBody } = require("./ctpNotice");
const { amendmentNotices } = require("./amendmentNotice");

// ── A ceiling on how much this can ever cost ────────────────────────
// Cloud Functions bill per instance-second and scale out on demand. The
// default ceiling is 100 concurrent instances, which is sized for an app with
// real traffic — this one serves sixteen phones for three days a year.
//
// What that default actually buys is a much larger bill for a bug. A trigger
// that starts erroring and retrying, or a burst of writes from an import
// script, can fan out to a hundred instances that each run to their timeout.
// Nothing here needs more than a handful at once: the busiest moment in this
// app's life is a round being finalized, which is one document write and one
// broadcast.
//
// Ten is generous for that and still bounds the damage to a tenth of the
// default. Functions do not fail when the ceiling is reached — Cloud Run
// queues the events and works through them, which for a push notification is
// entirely fine.
//
// minInstances stays at its default of ZERO, which is the other half of this:
// a warm instance bills whether or not anybody uses it, and this app is idle
// 362 days a year. Cold starts on a notification nobody is watching for are
// the right trade.
setGlobalOptions({ maxInstances: 10 });

initializeApp();
const db = getFirestore();
const messaging = getMessaging();

const TOKENS_COL = "bc_notification_tokens";

// ── Send to one player, across every device they have registered ────
// Stale tokens are deleted as they are discovered. FCM is the only thing
// that knows a browser has been wiped or a PWA uninstalled, and it only
// tells you by rejecting a send — so this is the only place the cleanup
// can happen, and skipping it means retrying dead devices forever.
async function sendToPlayer(playerId, payload) {
  if (!playerId) return { sent: 0, failed: 0, cleaned: 0, muted: 0, errors: ["missing_playerId"] };

  let snap;
  try {
    snap = await db.collection(TOKENS_COL).where("player_id", "==", playerId).get();
  } catch (err) {
    logger.error("token query failed", { playerId, err: err?.message });
    throw new HttpsError("internal", `Firestore query failed: ${err?.message || err}`);
  }
  if (snap.empty) return { sent: 0, failed: 0, cleaned: 0, muted: 0, errors: ["no_tokens_registered"] };

  // Every value in an FCM data block must be a string — a number silently
  // fails the whole send rather than being coerced.
  const data = {
    ...Object.fromEntries(
      Object.entries(payload.data || {})
        .filter(([, v]) => v != null)
        .map(([k, v]) => [k, String(v)])
    ),
    title: payload.title || "The Bourbon Cup",
    body: payload.body || "",
  };

  let sent = 0, failed = 0, cleaned = 0, muted = 0;
  const errors = [];

  for (const doc of snap.docs) {
    const token = doc.data().token;
    if (!token) continue;
    // ── The per-type switches ────────────────────────────────────────
    // Set in My Account → Notifications and stored on this row (see
    // lib/notifications for why they live here rather than in a document
    // of their own). The gate is HERE rather than in the three triggers
    // above, so a type added later cannot be added without one.
    //
    // An ABSENT map is all-on: every token registered before the switches
    // existed has no `types` at all, and the honest reading of that is
    // "never turned anything off". Only an explicit false mutes.
    //
    // `test` is deliberately ungated. The test button exists to answer
    // "is push working on this phone at all", and a diagnostic that a
    // preference can silence answers the wrong question.
    if (data.type && data.type !== "test" && doc.data().types?.[data.type] === false) {
      muted++;
      continue;
    }
    try {
      await messaging.send({
        token,
        // The data block stays canonical — the web's service worker renders
        // from it, and every platform gets it alongside whatever else is here.
        data,
        // TTL an hour: a "time to attest" that arrives the next morning is
        // worse than one that never arrives. Urgency high so a dozing
        // phone wakes for it.
        webpush: { headers: { TTL: "3600", Urgency: "high" } },
        // ── The two transports that cannot render a data message ────────
        // This was data-only, and on the web that is right: the service
        // worker reads title and body out of `data` and calls
        // showNotification itself, which is what lets it decide about badges
        // and tap targets.
        //
        // A WKWebView has no service worker. Nothing on the phone is running
        // to render anything, and an APNs payload with no `aps.alert` is not
        // a notification — it is a silent background push with nothing to
        // display. So the send SUCCEEDED, FCM reported one delivery, and the
        // phone stayed dark. Android has the same hole for the same reason
        // now that it is Capacitor rather than a Trusted Web Activity: a
        // data-only message wakes the app instead of the tray.
        //
        // Per-platform blocks rather than a top-level `notification`, which
        // is the trap next door: a notification message is auto-displayed by
        // the web SDK as well, and the service worker would still draw its
        // own — one push, two banners, on the platform that was working.
        apns: {
          headers: { "apns-priority": "10" },
          payload: { aps: { alert: { title: data.title, body: data.body }, sound: "default" } },
        },
        android: {
          ttl: 3600 * 1000,
          priority: "high",
          notification: { title: data.title, body: data.body },
        },
      });
      sent++;
      try { await doc.ref.update({ last_seen_at: Date.now() }); } catch { /* swallow */ }
    } catch (err) {
      failed++;
      const code = err?.errorInfo?.code || err?.code || "unknown";
      errors.push(`${code}: ${err?.errorInfo?.message || err?.message || String(err)}`);
      logger.error("messaging.send failed", { playerId, docId: doc.id, code });
      const stale =
        code === "messaging/registration-token-not-registered" ||
        code === "messaging/invalid-registration-token" ||
        code === "messaging/invalid-argument";
      if (stale) {
        try { await doc.ref.delete(); cleaned++; } catch { /* swallow */ }
      }
    }
  }
  // `muted` is reported rather than folded into `sent` or `failed`: a push
  // that nobody was sent because everybody switched that type off is a
  // working system, and reading it as a failure would send somebody hunting
  // for a bug in FCM.
  return { sent, failed, cleaned, muted, errors };
}

// Fan out, and log once for the whole fan rather than once per player —
// a per-player log line for a twenty-person field buries the one that
// actually failed.
async function broadcast(recipients, payload, label) {
  let sent = 0, failed = 0;
  const problems = {};
  for (const pid of [...new Set(recipients)].filter(Boolean)) {
    try {
      const r = await sendToPlayer(pid, payload);
      sent += r.sent; failed += r.failed;
      // "No tokens" is the normal state for anyone who never turned push
      // on. It is not a problem and must not read as one.
      if (r.errors.length && !r.errors.every(e => e === "no_tokens_registered")) problems[pid] = r.errors;
    } catch (e) {
      problems[pid] = [e?.message || String(e)];
    }
  }
  logger.info(`${label} broadcast complete`, {
    recipients: recipients.length, sent, failed, problemPlayers: Object.keys(problems),
  });
  return { sent, failed };
}

// ── Helpers ─────────────────────────────────────────────────────────
// The four players in a match, from the match document. Matches store
// teamA / teamB as arrays of player ids (see src/lib/groups matchPlayers),
// so this is that same function on the server.
async function matchPlayerIds(matchId) {
  if (!matchId) return [];
  try {
    const snap = await db.collection("bc_matches").doc(String(matchId)).get();
    if (!snap.exists) return [];
    const m = snap.data();
    return [...(m.teamA || []), ...(m.teamB || [])].filter(Boolean);
  } catch (e) {
    logger.warn("matchPlayerIds failed", { matchId, err: e?.message });
    return [];
  }
}

// Everyone in one edition. Used only by the round-final broadcast, which is
// genuinely tournament-wide.
//
// Returns the ROWS rather than the ids: the same query answers both halves of
// that broadcast — who to send to, and what to call the men who took the pins
// — and asking twice would be a second read of the same documents plus a
// `nameOf` query per winner on top.
async function rosterFor(tournamentId) {
  try {
    const snap = await db.collection("bc_players")
      .where("tournament_id", "==", tournamentId).get();
    return snap.docs.map(d => d.data()).filter(p => p?.player_id);
  } catch (e) {
    logger.warn("rosterFor failed", { tournamentId, err: e?.message });
    return [];
  }
}

// Every standing pin for one round.
//
// Two equality filters and no ordering, so this needs no composite index —
// Firestore serves it off the single-field indexes it maintains by default.
async function ctpTagsFor(tournamentId, round) {
  try {
    const snap = await db.collection("bc_ctp")
      .where("tournament_id", "==", tournamentId)
      .where("round", "==", round).get();
    return snap.docs.map(d => d.data());
  } catch (e) {
    logger.warn("ctpTagsFor failed", { tournamentId, round, err: e?.message });
    return [];
  }
}

// Who bought into CTP. An array of player ids, or NULL when no director has
// ever opened the buy-in panel — and null means everybody, which is what
// every tournament played before buy-ins existed was (see lib/betting inField).
//
// Found by QUERY rather than by doc id, because the id depends on whether the
// edition is namespaced (`bc_2026__bc_settings_main`) or is the original
// bc_2025 (a bare `bc_settings_main`), and only the client knows which. Every
// document in the collection carries its tournament_id, so the query does not
// have to.
//
// A failure reads as null — everybody — rather than as nobody. The worse of
// the two wrong answers is silently dropping the man who won the pin.
async function ctpFieldFor(tournamentId) {
  try {
    const snap = await db.collection("bc_tournament_settings")
      .where("tournament_id", "==", tournamentId).get();
    const doc = snap.docs.find(d => d.id.endsWith("bc_settings_main"));
    const ids = doc?.data()?.ctp_in;
    return Array.isArray(ids) ? ids : null;
  } catch (e) {
    logger.warn("ctpFieldFor failed", { tournamentId, err: e?.message });
    return null;
  }
}

// ── The edits a reopened round collected ────────────────────────────
// Written by the client while the round was open for amendment (see
// src/lib/scoreEdits), one document per hole or handicap that moved. Scoped
// to the amendment as well as the round: a round reopened twice was corrected
// twice, and replaying the first correction's holes on the second finalize
// would tell a man his card moved when it did not.
//
// Three equality filters and no ordering, so this needs no composite index.
async function amendmentEditsFor(tournamentId, round, amendSeq) {
  try {
    const snap = await db.collection("bc_score_edits")
      .where("tournament_id", "==", tournamentId)
      .where("round_number", "==", round)
      .where("amend_seq", "==", amendSeq).get();
    return snap.docs.map(d => d.data());
  } catch (e) {
    logger.warn("amendmentEditsFor failed", { tournamentId, round, amendSeq, err: e?.message });
    return [];
  }
}

// Who each player shares a card with, for one round: { pid: [everyone in his
// match] }. One query for the round rather than one per affected player —
// a correction can touch half a dozen men and the matches are the same eight
// documents for all of them.
//
// A player in two matches of one round (Round 4 puts seven against seven and
// nothing forbids it elsewhere) accumulates rather than overwrites, so
// nobody who shared a card with him is dropped.
async function matchmatesFor(tournamentId, round) {
  const out = {};
  try {
    const snap = await db.collection("bc_matches")
      .where("tournament_id", "==", tournamentId)
      .where("round", "==", round).get();
    for (const doc of snap.docs) {
      const m = doc.data();
      const pids = [...(m.teamA || []), ...(m.teamB || [])].filter(Boolean);
      for (const pid of pids) {
        out[pid] = [...new Set([...(out[pid] || []), ...pids.filter(x => x !== pid)])];
      }
    }
  } catch (e) {
    logger.warn("matchmatesFor failed", { tournamentId, round, err: e?.message });
  }
  return out;
}

const nameOf = async (playerId) => {
  if (!playerId) return "Someone";
  try {
    const snap = await db.collection("bc_players").where("player_id", "==", playerId).limit(1).get();
    return snap.empty ? "Someone" : (snap.docs[0].data().name || "Someone");
  } catch { return "Someone"; }
};

// ═══════════════════════════════════════════════════════════════════
//  TRIGGER 1 — a card was signed → the others need to attest
// ═══════════════════════════════════════════════════════════════════
// ── Who a card belongs to ──────────────────────────────────────────
// The signature document says so itself, and that is new. It used to be
// derived — read the match, take its players — which is right on every
// format but one: Team Best Ball's match is EIGHT A SIDE across four tee
// times, and a card there is one WAVE of four (see src/lib/cardSigs). Derived
// from the match, a foursome signing its own card pushed "time to attest" at
// all fifteen other men, twelve of whom the app will not even offer the
// button to.
//
// So the client writes `card_pids`, and this prefers it. The fallback is the
// old derivation, and it is load-bearing in both directions: every signature
// already in Firestore predates the field, and a phone on an older bundle
// goes on writing documents without it. On every format but Team Best Ball
// the two answers are the same list.
const cardPlayerIds = async (sig) => {
  const own = Array.isArray(sig?.card_pids) ? sig.card_pids.filter(Boolean) : [];
  if (own.length) return own;
  return matchPlayerIds(sig?.match_id);
};

// Fires on the CREATE of a bc_card_sigs document. A create is a signature;
// the updates that follow are attestations arriving one at a time, and
// re-firing on those would push "time to attest" at the very people who
// just did, over and over.
//
// Recipients are the CARD's players minus the signer and minus anyone who
// has somehow already attested — see cardPlayerIds above for why that is not
// the match's. A card that auto-attested at signing time (nobody else on it)
// has no recipients and sends nothing.
exports.onCardSigned = onDocumentWritten("bc_card_sigs/{docId}", async (event) => {
  try {
    const before = event.data.before?.exists ? event.data.before.data() : null;
    const after = event.data.after?.exists ? event.data.after.data() : null;
    if (!after || before) return;   // CREATE only

    const { match_id, round_number, signed_by, attested_by = [], tournament_id } = after;
    if (!match_id || !signed_by) {
      logger.warn("onCardSigned: incomplete document", { docId: event.params.docId, match_id, signed_by });
      return;
    }

    const pids = await cardPlayerIds(after);
    const recipients = pids.filter(pid => pid !== signed_by && !attested_by.includes(pid));
    if (!recipients.length) {
      logger.info("onCardSigned: nobody to notify", { match_id, round_number });
      return;
    }

    const signer = await nameOf(signed_by);
    await broadcast(recipients, {
      title: "Time to attest your card",
      body: `${signer} signed your Round ${round_number} card — open Scoring to attest it.`,
      data: { type: "attest_ready", round: round_number, match_id, tournament_id, url: "/#scoring" },
    }, "attest_ready");
  } catch (err) {
    logger.error("onCardSigned error", { err: err?.message, stack: err?.stack?.slice(0, 500) });
  }
});

// ═══════════════════════════════════════════════════════════════════
//  TRIGGER 2 — the last attestation landed → the card is final
// ═══════════════════════════════════════════════════════════════════
// The transition that matters is `attested` false→true, which happens
// exactly once per card. Everyone in the match hears about it, the signer
// included: they are the one person who has been waiting on it.
//
// Not sent for a card the director force-attested. That is a housekeeping
// action taken because the players had already left, and telling four
// people their card is final is only useful when one of them did it.
exports.onCardAttested = onDocumentWritten("bc_card_sigs/{docId}", async (event) => {
  try {
    const before = event.data.before?.exists ? event.data.before.data() : null;
    const after = event.data.after?.exists ? event.data.after.data() : null;
    if (!after) return;
    if (after.attested !== true) return;
    if (before?.attested === true) return;          // already final; not a transition
    if (after.attested_forced_at) return;           // director housekeeping, not news

    const { match_id, round_number, tournament_id } = after;
    const pids = await cardPlayerIds(after);
    if (!pids.length) return;

    await broadcast(pids, {
      title: "Card is final",
      body: `Your Round ${round_number} card is signed and attested by everyone.`,
      data: { type: "card_final", round: round_number, match_id, tournament_id, url: "/#scoring" },
    }, "card_final");
  } catch (err) {
    logger.error("onCardAttested error", { err: err?.message, stack: err?.stack?.slice(0, 500) });
  }
});

// ── The amendment half of TRIGGER 3 ─────────────────────────────────
// A finished round was reopened, corrected and finalized again. Everybody
// whose card moved hears exactly what moved on it, and everybody who shared
// that card hears that it moved — see amendmentNotice.js for why the second
// group is on the list at all.
//
// This is deliberately NOT a whole-roster broadcast. A correction to one
// fourball is not news for the other twelve men, and the field-wide push that
// already went out when the round first closed said everything they need. The
// people with standing here are the ones who signed and attested the card.
//
// A silent return when there is nothing on file is the correct outcome and
// the common one: most amendments are reopened to fix a SETTING — a Nassau
// pot, a format — which moves nobody's card and records no edits (see
// src/lib/scoreEdits for what does and does not count). Sending "your card
// was corrected" to a field whose cards are untouched would be the app
// inventing an alarm.
async function sendAmendmentNotices({ after, round_number, tournament_id }) {
  const amendSeq = after.amend_count || 0;
  const edits = await amendmentEditsFor(tournament_id, round_number, amendSeq);
  if (!edits.length) {
    logger.info("amendment finalized with no card changes", { round_number, tournament_id, amendSeq });
    return;
  }

  const matchmates = await matchmatesFor(tournament_id, round_number);
  const notices = amendmentNotices({ round: round_number, edits, matchmates });
  if (!notices.length) return;

  let sent = 0, failed = 0;
  const problems = {};
  for (const n of notices) {
    try {
      // One send per recipient rather than a broadcast, because the BODY
      // differs per player — that is the whole point of the notice. broadcast()
      // takes one payload for everybody and cannot express it.
      const r = await sendToPlayer(n.playerId, {
        title: n.title,
        body: n.body,
        data: {
          type: "card_amended",
          round: round_number,
          tournament_id,
          amend_seq: amendSeq,
          // Straight to the round summary, which is where the corrected
          // matches and the moved result actually are. Same hash the
          // round-final push uses; see src/lib/deepLink.
          url: `/#round/${round_number}`,
        },
      });
      sent += r.sent; failed += r.failed;
      if (r.errors.length && !r.errors.every(e => e === "no_tokens_registered")) problems[n.playerId] = r.errors;
    } catch (e) {
      problems[n.playerId] = [e?.message || String(e)];
    }
  }
  logger.info("card_amended broadcast complete", {
    round_number, amendSeq, recipients: notices.length,
    ownCard: notices.filter(n => n.ownCard).length,
    sent, failed, problemPlayers: Object.keys(problems),
  });
}

// ═══════════════════════════════════════════════════════════════════
//  TRIGGER 3 — the director finalized a round
// ═══════════════════════════════════════════════════════════════════
// bc_round_locks carries the round gate (see src/lib/roundLocks): `locked`
// means the handicaps are frozen, `final` means the round is over and the
// next one is open on every device. The false→true edge on `final` is the
// one moment the whole field needs to hear about, and it is the moment
// scoring moves out from under them.
// ── Is this round still behind the blackout? ────────────────────────
// The closing round is played sealed and turned over a hole at a time in
// front of the room (src/lib/reveal.js). Nothing on this side of the wire
// knew that: the blackout is enforced in the client by subtracting scores,
// and a Cloud Function is not on that path — so the one notification that
// speaks for a whole round was free to speak for a round nobody had been
// shown yet.
//
// Mirrors `isConcealing` in src/lib/reveal, cut down to the case this file
// has: `final` is being set true by the very write that triggered us, so the
// question reduces to "has the reveal finished walking". `reveal_a` / `reveal_b`
// are the per-side counters, `reveal_through` the older single one that a
// director's ALL button still writes; the round is out when BOTH sides are.
//
// An unset `sealed` flag falls back to the format, exactly as resolveSealed
// does, because that fallback is the half that matters: a Team Best Ball
// round nobody opened the form for is still played in the dark.
//
// FAILS CLOSED. A round document we cannot read is treated as concealing —
// a push that never goes out is a notification nobody got, and a push that
// goes out early is the ending, on sixteen phones, an hour before the room
// sits down.
const SEAL_DEFAULT_FORMATS = ["team_best_ball"];
const HOLE_COUNT = 18;

async function roundIsConcealing(tournamentId, round) {
  try {
    const snap = await db.collection("bc_rounds")
      .where("tournament_id", "==", tournamentId)
      .where("round_number", "==", round).get();
    const tr = snap.docs[0]?.data();
    if (!tr) {
      logger.warn("roundIsConcealing: no round document", { tournamentId, round });
      return true;
    }
    const sealed = tr.sealed == null ? SEAL_DEFAULT_FORMATS.includes(tr.format) : !!tr.sealed;
    if (!sealed) return false;
    const at = (own) => {
      const n = Math.floor(Number(own == null ? tr.reveal_through : own));
      return Number.isFinite(n) ? Math.max(0, Math.min(HOLE_COUNT, n)) : 0;
    };
    return Math.min(at(tr.reveal_a), at(tr.reveal_b)) < HOLE_COUNT;
  } catch (e) {
    logger.warn("roundIsConcealing failed — treating as sealed", { tournamentId, round, err: e?.message });
    return true;
  }
}

exports.onRoundFinal = onDocumentWritten("bc_round_locks/{docId}", async (event) => {
  try {
    const before = event.data.before?.exists ? event.data.before.data() : null;
    const after = event.data.after?.exists ? event.data.after.data() : null;
    if (!after) return;
    if (after.final !== true) return;
    if (before?.final === true) return;             // re-save of an already-final round

    const { round_number, tournament_id } = after;
    if (!tournament_id) {
      logger.warn("onRoundFinal: no tournament_id, cannot resolve a roster", { docId: event.params.docId });
      return;
    }

    // ── Not a word while the round is still sealed ──────────────────
    // A director can finalize the closing round before the ceremony has
    // walked all eighteen — the app only nudges against it (revealPending
    // suppresses the prompt), Admin → Rounds still allows it — and this
    // notification then told the entire roster that the round was over and
    // "the leaderboard is up to date", with the pins the round had just
    // played in the body. That is the ending, delivered to a lock screen,
    // while the room is still on the seventh hole.
    //
    // It is not re-sent when the reveal finishes: this trigger fires on the
    // false→true edge of `final` and that edge is already spent. A push
    // nobody gets on the one evening everybody is in the same room watching
    // the same television is the cheaper of the two failures by a distance.
    //
    // It is FIRST, ahead of the amendment branch below, and that order is
    // load-bearing: an amendment notice names the holes that moved, so one
    // sent on a round still being concealed would read the closing round out
    // to the field off a lock screen — the same leak, arriving by a different
    // door. A correction made while the round is sealed therefore says
    // nothing, on the same trade the seal always makes.
    if (await roundIsConcealing(tournament_id, round_number)) {
      logger.info("onRoundFinal: round still concealing, no push", { tournament_id, round_number });
      return;
    }

    // ── A RE-finalize is a different event ──────────────────────────
    // A round that was reopened and corrected (lib/roundAmend) ends on this
    // same false→true edge, and the message below is wrong for it twice over:
    // "Round 2 is final" already went to this field on Friday, and the pins
    // it carries have not changed. Sending it again tells sixteen men
    // something they know and nothing they don't — while the one fact that
    // IS new, that a card they signed has moved, goes unsaid.
    //
    // So the amendment path takes over entirely rather than sending
    // alongside: two pushes a minute apart, one of them stale, is how a
    // player learns to dismiss both.
    //
    // Keyed on amend_count rather than on a flag the finalize writes, so it
    // cannot disagree with the audit trail the reopen left behind.
    if ((after.amend_count || 0) > 0) {
      await sendAmendmentNotices({ after, round_number, tournament_id });
      return;
    }

    const roster = await rosterFor(tournament_id);
    const pids = roster.map(p => p.player_id);
    if (!pids.length) return;

    // ── What the body says ──────────────────────────────────────────
    // The pins, when the round played any and anybody took one. See
    // ctpNotice.js for the character budget this is written to and for why
    // the names come out as initials.
    //
    // `after.hole_pars` is the round lock's own frozen par table, which is
    // what makes this cost two reads rather than four: the lock already
    // carries the course's holes as they were when the round was sealed, so
    // there is no course document to fetch and no chance of reading a hole
    // the director has re-pointed since.
    //
    // The old sentence is the fallback, and it is still the right one for a
    // round with no par 3s on it.
    const [tags, ctpIn] = await Promise.all([
      ctpTagsFor(tournament_id, round_number),
      ctpFieldFor(tournament_id),
    ]);
    const pins = ctpBody({ pars: after.hole_pars, tags, ctpIn, roster });

    await broadcast(pids, {
      title: `Round ${round_number} is final`,
      body: pins || "Handicaps and results are frozen — the leaderboard is up to date.",
      // `/#round/N` opens the round summary over the leaderboard — the
      // matches, the pins, the skins, low net and the money hole, which is
      // the rest of the answer the body has no room for. The hash is spelled
      // by roundSummaryHash in src/lib/deepLink, which is what reads it; this
      // is the one copy of it that module cannot own.
      //
      // A phone on a bundle older than that reader ignores the hash and opens
      // on its default tab, which is what every tap did before it existed.
      data: { type: "round_final", round: round_number, tournament_id, url: `/#round/${round_number}` },
    }, "round_final");
  } catch (err) {
    logger.error("onRoundFinal error", { err: err?.message, stack: err?.stack?.slice(0, 500) });
  }
});

// ═══════════════════════════════════════════════════════════════════
//  CALLABLE — send myself a test
// ═══════════════════════════════════════════════════════════════════
// The Notifications page's "send a test" button. Worth having: the failure
// modes for iOS PWA push are numerous and all of them look identical from
// the settings screen (a toggle that says On). This is the only way for a
// player to find out before it matters that their phone is not actually
// going to buzz.
//
// It sends only to the player id it is given, and the worst it can do is
// notify someone else's phone once — which is the same power anyone with
// the app already has by signing a card.
exports.sendTestPush = onCall(async (request) => {
  const playerId = request.data?.playerId;
  if (!playerId) throw new HttpsError("invalid-argument", "playerId is required");

  const result = await sendToPlayer(playerId, {
    title: "The Bourbon Cup",
    body: "Notifications are working on this device.",
    data: { type: "test", url: "/" },
  });
  logger.info("sendTestPush", { playerId, ...result });
  return result;
});

// ═══════════════════════════════════════════════════════════════════
//  CALLABLE 2 — delete my account
// ═══════════════════════════════════════════════════════════════════
// App Store review guideline 5.1.1(v): an app with account creation has to
// offer account deletion from inside the app. My Account → Delete Account
// calls this.
//
// ── Why it is here and not in the client ──────────────────────────
// Every step is something the security rules deny a client, on purpose:
// bc_accounts has `delete: if false`; bc_players is director-only apart
// from the narrow claim update, which cannot write a null auth_uid; and
// deleting an Auth user from a phone demands a recent login. The admin SDK
// bypasses rules, so this runs the whole teardown in one place instead of
// four loosened rules. See the note in src/lib/accounts.js.
//
// ── It takes no arguments, and that is the security model ─────────
// The uid comes from the verified auth context, never from the payload.
// There is no way to phrase a call to this that deletes somebody else.
//
// ── Order ─────────────────────────────────────────────────────────
// Firestore first, Auth user last. The reverse would revoke the caller's
// own token mid-run and leave a half-deleted account: the login gone, the
// membership still granting writes to nobody.
//
// Roster rows are unlinked, not deleted: since sign-in landed, the row is a
// tournament entry the director created — a name, a handicap, and scores
// other players attested to — and the account is the auth_* fields pointing
// at it. Unlinking is also what frees the name to be claimed again.
//
// ACROSS EDITIONS. A uid can sit on several roster rows: editions clone the
// roster, so a player linked in bc_2025 is still linked in bc_2026. The
// query is deliberately unscoped by tournament — deleting an account means
// every edition, or next year's app signs them straight back in.
// ─────────────────────────────────────────────────────────────────────────
//  revokeAppleToken — telling Apple the account is gone
// ─────────────────────────────────────────────────────────────────────────
// Ported from WBC, and it fixes a hole rather than tidying one.
//
// App Store guideline 5.1.1(v) requires an app offering Sign in with Apple to
// REVOKE the token when the account is deleted; without it the app stays
// listed under Settings → Apple Account on a phone whose account it no longer
// holds. Deleting the Firebase user does not do that.
//
// ── Why the client cannot finish the job on iOS ──
// The web path works and is left alone: a popup reauth yields an OAuth ACCESS
// token, and Firebase's own revokeAccessToken takes it from there.
//
// Native does not, and it failed SILENTLY. Apple's native sheet
// (ASAuthorizationAppleIDCredential) has no OAuth access token at all — it
// returns an authorization CODE, which is what the Capacitor plugin surfaces
// (`authorizationCode`, documented "Only available for Apple Sign-in on iOS").
// So lib/auth's native branch read `credential.accessToken`, got undefined,
// and returned `no_token` — every iOS deletion opened a Face ID sheet, did
// nothing with it, and reported nothing. Firebase's revokeAccessToken will not
// take the code, so the exchange has to happen somewhere holding Apple's key.
// Here.
//
// ── The client_id is the bundle id, not the Services ID ──
// An authorization code is bound to the client that obtained it. A code from
// the native sheet belongs to com.thebourboncup.app; a code from the web flow
// belongs to the Services ID. Sending the wrong one gets `invalid_client` from
// Apple, which is the failure that looks like a bad key and is not. The caller
// says which it has, and APPLE_CLIENT_ID is the default for the web shape.
//
// ── Everything it needs, and none of it in the repo ──
//   APPLE_PRIVATE_KEY  the .p8 contents, as a Functions SECRET
//   APPLE_KEY_ID       the key's 10-character id
//   APPLE_TEAM_ID      the Apple Developer team id
//   APPLE_CLIENT_ID    the Services ID used by the WEB sign-in flow
//   APPLE_BUNDLE_ID    the iOS bundle id (defaults to com.thebourboncup.app)
//
// Unset, it throws `failed-precondition` and the caller proceeds with the
// deletion — see lib/auth. A revocation that cannot run must never be allowed
// to strand somebody inside an account they asked to delete.
const APPLE_PRIVATE_KEY = defineSecret("APPLE_PRIVATE_KEY");

const appleParam = (name, fallback = "") => (process.env[name] || fallback).trim();

exports.revokeAppleToken = onCall({ secrets: [APPLE_PRIVATE_KEY] }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first.");

  const authorizationCode = request.data?.authorizationCode;
  if (!authorizationCode) throw new HttpsError("invalid-argument", "authorizationCode required");

  const keyId = appleParam("APPLE_KEY_ID");
  const teamId = appleParam("APPLE_TEAM_ID");
  const webClientId = appleParam("APPLE_CLIENT_ID");
  const bundleId = appleParam("APPLE_BUNDLE_ID", "com.thebourboncup.app");
  // "native" is the iOS sheet; anything else is the web flow's Services ID.
  const clientId = request.data?.platform === "native" ? bundleId : webClientId;

  let privateKey = "";
  try { privateKey = APPLE_PRIVATE_KEY.value(); } catch { privateKey = ""; }

  if (!privateKey || !keyId || !teamId || !clientId) {
    // Named precisely, because the person who sees this is the one who can
    // fix it and the four causes have four different fixes.
    const missing = [
      !privateKey && "APPLE_PRIVATE_KEY",
      !keyId && "APPLE_KEY_ID",
      !teamId && "APPLE_TEAM_ID",
      !clientId && (request.data?.platform === "native" ? "APPLE_BUNDLE_ID" : "APPLE_CLIENT_ID"),
    ].filter(Boolean);
    logger.warn("revokeAppleToken not configured", { missing });
    throw new HttpsError("failed-precondition", `Apple revocation is not configured: ${missing.join(", ")}`);
  }

  // 1. The client secret — a short-lived ES256 JWT signed with the .p8.
  const jwt = require("jsonwebtoken");
  let clientSecret;
  try {
    clientSecret = jwt.sign({}, privateKey.replace(/\\n/g, "\n"), {
      algorithm: "ES256",
      keyid: keyId,
      issuer: teamId,
      audience: "https://appleid.apple.com",
      subject: clientId,
      expiresIn: "5m",
    });
  } catch (err) {
    logger.error("Apple client secret sign failed", { reason: err?.message });
    throw new HttpsError("internal", "Could not build the Apple client secret.");
  }

  // 2. Exchange the authorization code for a refresh token. The code is
  //    SINGLE-USE and expires in about five minutes, which is why the client
  //    obtains it fresh at deletion time rather than at sign-in.
  const tokenResp = await fetch("https://appleid.apple.com/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: authorizationCode,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokenJson = await tokenResp.json().catch(() => ({}));
  if (!tokenResp.ok) {
    logger.warn("Apple token exchange refused", { status: tokenResp.status, error: tokenJson?.error });
    throw new HttpsError("internal", `Apple refused the authorization code: ${tokenJson?.error || tokenResp.status}`);
  }

  // 3. Revoke it. A refresh token revokes the whole grant; an access token
  //    revokes only itself, so the refresh token is the one to send.
  const token = tokenJson.refresh_token || tokenJson.access_token;
  const tokenTypeHint = tokenJson.refresh_token ? "refresh_token" : "access_token";
  if (!token) throw new HttpsError("internal", "Apple returned no token to revoke.");

  const revokeResp = await fetch("https://appleid.apple.com/auth/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      token,
      token_type_hint: tokenTypeHint,
    }).toString(),
  });
  if (!revokeResp.ok) {
    const body = await revokeResp.text().catch(() => "");
    logger.warn("Apple revoke refused", { status: revokeResp.status, body: body.slice(0, 200) });
    throw new HttpsError("internal", `Apple refused the revocation: ${revokeResp.status}`);
  }

  logger.info("revokeAppleToken", { uid: request.auth.uid, tokenTypeHint });
  return { revoked: true };
});

// ─────────────────────────────────────────────────────────────────────────
//  Auth pairing — moving a claimed name to a new sign-in
// ─────────────────────────────────────────────────────────────────────────
// Ported from WBC. The problem it solves is small and it recurs every year:
// a man signs in with Google one summer and taps Apple the next — new phone,
// muscle memory, whichever button is on top. That is a different uid, and his
// name on the roster is already claimed by the old one, so the claim screen
// has nothing to offer him.
//
// The manual fix already exists — a director unlinks the row in Admin →
// Players and he re-claims it — and it stays the fallback. This makes it
// self-service, which matters on a Thursday when the director is driving.
//
// ── What a pairing code is, and what it deliberately is not ──
// It moves a ROSTER LINK. It does not grant access to the tournament: the
// claiming account must ALREADY hold a membership, which means it has already
// been through the invite code. So a leaked pairing code buys nothing that
// the invite code does not already gate, and the two doors stay separate —
// this is emphatically not a second way into the cup.
//
// bc_auth_pairings is written only by these functions, through the admin SDK.
// No client may read or write it; the default-deny at the bottom of
// firestore.rules covers it, and there is an explicit block there saying so
// rather than leaving it to the reader to notice.
const PAIRING_COL = "bc_auth_pairings";
const PAIRING_TTL_MS = 15 * 60 * 1000;

// No I, O, 0 or 1. This gets read off one phone and typed into another, often
// by somebody standing up, and those four are the pairs that get mistyped.
const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIRING_LENGTH = 8;

const makePairingCode = () => {
  const bytes = require("node:crypto").randomBytes(PAIRING_LENGTH);
  let out = "";
  for (let i = 0; i < PAIRING_LENGTH; i++) out += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  return out;
};

// The roster rows this uid has claimed, across every edition. Editions clone
// the roster, so a man who has played three years has three rows and all of
// them have to move together — leaving one behind is how he ends up claimed
// in 2026 and a spectator in 2025.
const claimedRows = (uid) => db.collection("bc_players").where("auth_uid", "==", uid).get();

exports.offerAuthPairing = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

  const rows = await claimedRows(uid);
  if (rows.empty) {
    throw new HttpsError("failed-precondition", "This sign-in hasn't claimed a name yet, so there's nothing to move.");
  }

  const playerIds = [...new Set(rows.docs.map(d => d.data()?.player_id || d.id).filter(Boolean))];
  const names = [...new Set(rows.docs.map(d => d.data()?.name).filter(Boolean))];

  // One live code per account. Re-asking replaces the old one rather than
  // leaving a second working code behind — a code somebody read out, then
  // gave up on, should stop working the moment they ask for another.
  const stale = await db.collection(PAIRING_COL).where("uid", "==", uid).get();
  for (const doc of stale.docs) await doc.ref.delete();

  const code = makePairingCode();
  const expiresAt = Date.now() + PAIRING_TTL_MS;
  await db.collection(PAIRING_COL).doc(code).set({
    uid, player_ids: playerIds, name: names[0] || "",
    created_at: Date.now(), expires_at: expiresAt,
  });

  logger.info("offerAuthPairing", { uid, playerIds });
  return { code, expiresAt, name: names[0] || "", playerIds };
});

exports.claimAuthPairing = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

  const code = String(request.data?.code || "").trim().toUpperCase();
  if (!code) throw new HttpsError("invalid-argument", "Enter the move code.");

  // A membership is required, and it is the whole security argument: this
  // moves a link between two accounts that are BOTH already in the
  // tournament. It is not a way in.
  const acct = await db.collection("bc_accounts").doc(uid).get();
  if (!acct.exists) {
    throw new HttpsError("failed-precondition", "Enter the tournament's invite code first, then move your name across.");
  }

  // Already holding a name. Moving a second one onto this account would leave
  // it claimed to two men, which no screen in the app expects.
  const mine = await claimedRows(uid);
  if (!mine.empty) {
    throw new HttpsError("failed-precondition", "This sign-in has already claimed a name. Ask a director to unlink it first.");
  }

  const ref = db.collection(PAIRING_COL).doc(code);
  const snap = await ref.get();
  // `invalid-argument`, not `not-found`. A missing CALLABLE also surfaces to
  // the client as `functions/not-found`, and the advice for the two is
  // opposite — "ask for a new code" against "nobody has deployed this yet".
  // See pairingError in lib/authPairing.
  if (!snap.exists) throw new HttpsError("invalid-argument", "That code isn't valid. Ask for a new one.");

  const pairing = snap.data() || {};
  if (!pairing.expires_at || pairing.expires_at < Date.now()) {
    await ref.delete();
    throw new HttpsError("deadline-exceeded", "That code has expired. Ask for a new one.");
  }
  if (pairing.uid === uid) {
    await ref.delete();
    throw new HttpsError("failed-precondition", "That code belongs to this sign-in already.");
  }

  // The rows as they stand NOW, not the ids captured when the code was made:
  // a director may have unlinked or re-drawn something in the fifteen minutes
  // in between, and the document is the truth about who holds what.
  const rows = await claimedRows(pairing.uid);
  if (rows.empty) {
    await ref.delete();
    throw new HttpsError("failed-precondition", "That sign-in no longer holds a name — ask a director.");
  }

  const token = await getAuth().getUser(uid).catch(() => null);
  const patch = {
    auth_uid: uid,
    // Cleared, never copied: the roster is publicly readable and the email
    // lives on the membership. See src/lib/accounts accountLabel.
    auth_email: null,
    auth_provider: token?.providerData?.[0]?.providerId?.replace(".com", "") || null,
    auth_linked_at: new Date().toISOString(),
  };

  const moved = [];
  for (const row of rows.docs) {
    await row.ref.set(patch, { merge: true });
    const pid = row.data()?.player_id || row.id;
    if (pid && !moved.includes(pid)) moved.push(pid);
  }

  // Push tokens are keyed by PLAYER id, not uid, so they follow the name and
  // need no rewrite. The old account keeps its membership and becomes an
  // ordinary spectator — it is still a real Google or Apple account somebody
  // owns, and deleting it here would be this function doing something nobody
  // asked it to.
  await ref.delete();

  logger.info("claimAuthPairing", { from: pairing.uid, to: uid, moved });
  return { moved, name: pairing.name || "" };
});

exports.deleteAccount = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");

  const summary = { unlinked: 0, tokens: 0, membership: false, playerIds: [] };

  // 1. Unlink every roster row this account claimed, in every edition.
  //    Nulls rather than deleted keys, matching lib/accounts.unlinkPatch —
  //    a merge that omitted them would leave the old values in place.
  const rows = await db.collection("bc_players").where("auth_uid", "==", uid).get();
  const unlink = {
    auth_uid: null, auth_email: null, auth_provider: null, auth_linked_at: null,
  };
  for (const row of rows.docs) {
    const pid = row.data()?.player_id || row.id;
    if (pid && !summary.playerIds.includes(pid)) summary.playerIds.push(pid);
    await row.ref.set(unlink, { merge: true });
    summary.unlinked += 1;
  }

  // 2. Every push token for those player ids, on every device. The client
  //    revokes THIS device's subscription with FCM before calling (only a
  //    browser can do that); these are the rows, including the ones for
  //    devices that are not in anyone's hand right now.
  for (const pid of summary.playerIds) {
    const toks = await db.collection(TOKENS_COL).where("player_id", "==", pid).get();
    for (const t of toks.docs) { await t.ref.delete(); summary.tokens += 1; }
  }

  // 3. The membership document — the thing every write in the project is
  //    gated on. After this the account can read the leaderboard and
  //    nothing else, which is the correct state for the half-second before
  //    the login itself goes.
  const acct = db.collection("bc_accounts").doc(uid);
  if ((await acct.get()).exists) { await acct.delete(); summary.membership = true; }

  // 4. The login. Refresh tokens are revoked first so another device holding
  //    a live session is logged out rather than running on a token that
  //    outlives the user record by up to an hour.
  try { await getAuth().revokeRefreshTokens(uid); }
  catch (err) { logger.warn("revokeRefreshTokens failed", { uid, err: err?.message }); }
  await getAuth().deleteUser(uid);

  logger.info("deleteAccount", { uid, ...summary });
  return summary;
});

// ─────────────────────────────────────────────────────────────────────────
//  onBudgetAlert — the photo library's circuit breaker
// ─────────────────────────────────────────────────────────────────────────
// Ported from WBC. Google Cloud budgets alert; they do not cap. The
// documented way to get a real stop is a function like this one that detaches
// the project from its billing account — which here would take Firestore,
// these functions and push down together, potentially with sixteen people
// mid-round trying to post scores. That trade is wrong at this size: the
// thing being protected costs less than a green fee, and the thing being
// broken is the tournament.
//
// So this breaker is scoped to the only surface that can actually run away —
// photo uploads. It writes a flag; the app reads it and hides the upload
// button (src/lib/media.js photoUploadsAllowed) and firestore.rules refuses
// the create outright. Scoring, leaderboards, pairings and notifications are
// deliberately untouched, and READING the gallery stays open: serving photos
// that already exist is bounded and cached, it is adding new ones that grows
// the bill forever.
//
// ── Wiring it up (once, in the console) ──────────────────────────────────
//   1. Create a Pub/Sub topic:            bc-budget-alerts
//   2. Billing → Budgets & alerts → edit the Cloud Storage budget →
//      Manage notifications → "Connect a Pub/Sub topic to this budget" →
//      pick bc-budget-alerts.
//   3. firebase deploy --only functions:onBudgetAlert
//
// Until all three are done this function never fires, and the app behaves
// exactly as if the breaker had never tripped — bc_config/photos does not
// exist, and a missing document means uploads are allowed. That is the
// intended resting state, not a half-configured one.
//
// The budget must stay SCOPED to Cloud Storage on this project. A billing-
// account-wide budget would trip this breaker on Firestore or Functions
// spend, disabling photos over a cost photos did not cause.
//
// ── Hysteresis, and why it re-arms itself ────────────────────────────────
// Budget alerts republish every ~20-30 minutes with the month's running
// total, and that total resets when the month rolls over. So the breaker
// closes again on its own in the new month, with no console visit — which is
// the behaviour you want for a monthly budget.
//
// Re-enabling at 50% rather than at the same 100% it tripped on is what stops
// it flapping open and shut while spend hovers on the line. A director can
// also clear it by hand: bc_config/photos is director-writable.
const { onMessagePublished } = require("firebase-functions/v2/pubsub");

const BUDGET_TOPIC = "bc-budget-alerts";
const TRIP_AT = 1.0;   // spent >= 100% of budget → stop uploads
const REARM_AT = 0.5;  // spent back under 50%    → allow them again

exports.onBudgetAlert = onMessagePublished(BUDGET_TOPIC, async (event) => {
  const msg = event?.data?.message?.json;
  if (!msg) {
    logger.warn("Budget alert with no JSON payload; ignoring.");
    return;
  }

  const cost = Number(msg.costAmount);
  const budget = Number(msg.budgetAmount);
  // A budget of zero would make every ratio infinite and trip the breaker on
  // the first cent. Refuse rather than guess.
  if (!Number.isFinite(cost) || !Number.isFinite(budget) || budget <= 0) {
    logger.warn("Budget alert with unusable amounts; ignoring.", { cost, budget });
    return;
  }

  const ratio = cost / budget;
  const ref = db.collection("bc_config").doc("photos");
  const current = (await ref.get()).data() || {};
  const disabled = !!current.uploadsDisabled;

  // Only WRITE on a transition. These messages arrive every twenty minutes
  // for the life of the budget; rewriting an unchanged flag each time would
  // fire the app's onSnapshot on every phone, all month, for nothing.
  if (!disabled && ratio >= TRIP_AT) {
    const currency = msg.currencyCode || "USD";
    await ref.set({
      uploadsDisabled: true,
      reason: `Photo uploads are paused — storage spend reached ${currency} ${cost.toFixed(2)} of a ${currency} ${budget.toFixed(2)} budget.`,
      costAmount: cost,
      budgetAmount: budget,
      budgetName: msg.budgetDisplayName || "",
      changedAt: new Date().toISOString(),
    }, { merge: true });
    logger.warn("Photo uploads DISABLED by budget breaker", { cost, budget, ratio });
    return;
  }

  if (disabled && ratio < REARM_AT) {
    await ref.set({
      uploadsDisabled: false,
      reason: "",
      costAmount: cost,
      budgetAmount: budget,
      changedAt: new Date().toISOString(),
    }, { merge: true });
    logger.info("Photo uploads RE-ENABLED by budget breaker", { cost, budget, ratio });
  }
});
