/** @vitest-environment jsdom */
// ══════════════════════════════════════════════════════════════════
//  Every screen renders. That is the whole assertion.
// ══════════════════════════════════════════════════════════════════
//
// Ported as a practice from WBC, where the Betting tab shipped DEAD ON TAP
// with lint, build and every unit test green — because no test had ever
// rendered it. `no-undef` cannot see JSX element names, so a component used
// but never imported lints clean and builds clean; `react/jsx-no-undef` is on
// for exactly that, but everything downstream of a bad import, a renamed
// export or a prop read off undefined only fails when somebody taps the tab.
//
// So this tests nothing about what these screens COMPUTE — that arithmetic
// lives in src/lib with its own suites. It mounts each one with plausible
// props and asserts nothing threw, and it covers the two states nobody
// develops against: the empty tournament and the finished one.
//
// Anything LAZY-LOADED needs this most. DataView's chunk is only fetched when
// somebody opens ☰ → Data, so a broken import there cannot fail anywhere else
// first.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";

// The screens under test reach for Firestore at import time (the db handle)
// and, in one case, subscribe on mount. Neither belongs in a mount test: this
// is about whether the tree renders, and a real listener would also be a real
// listener pointed at the live tournament.
// lib/auth calls warmAuth() at module scope — a real getRedirectResult against
// a real auth instance, fired the moment the module is evaluated (which is the
// point: it is a cold network fetch racing the user's thumb). Importing App.jsx
// for the scoring screen below evaluates it, so it is stubbed here. Everything
// any module in the tree imports from it is listed; a missing name fails loudly
// rather than at the call.
vi.mock("../lib/auth", () => ({
  PROVIDERS: { GOOGLE: "google.com", APPLE: "apple.com" },
  signIn: async () => ({ user: null, error: null }),
  signOutUser: async () => {},
  onAuthUser: () => () => {},
  consumeRedirectResult: async () => ({ user: null, error: null }),
  isCancelled: () => false,
  whenAuthReady: async () => {},
  providerLabel: () => "account",
}));

vi.mock("../firebase", () => ({
  db: { subscribe: () => () => {}, upsert: async () => null, delete: async () => null, get: async () => [] },
  TOURNAMENT_ID: "bc_test",
  editionDocId: (id) => id,
  getTournamentYear: () => 2026,
  writeFailure: () => "failed",
  writeTracker: { track: (p) => p, state: () => ({ pending: 0, kinds: {}, since: null, refused: 0, refusedKinds: {} }), subscribe: () => () => {} },
  // The rest of the module's surface, needed once App.jsx is in the tree: it
  // reaches the whole of it, and so do the screens it imports.
  firebaseApp: {},
  getMessagingInstance: async () => null,
  getActiveTournamentId: () => "bc_test",
  getDefaultEditionId: () => "bc_test",
  setActiveTournamentId: () => {},
  readUserSession: () => null,
  writeUserSession: () => {},
  readTournamentIdentity: () => null,
  writeTournamentIdentity: () => {},
  spectatorSession: () => null,
  BOOTSTRAP_DIRECTOR: "bootstrap_director",
  SPECTATOR_ID: "spectator",
}));

import { TripInfo } from "./TripInfo";
import { PlayersView } from "./PlayersView";
import { BudgetAdmin } from "./Budget";
import { LedgerAdmin } from "./Ledger";
import { SideBets } from "./SideBets";
import { CtpPrompt } from "./CtpPrompt";
import { PlayerActivityPanel } from "./PlayerActivityPanel";
import { SyncBanner } from "./SyncBanner";
import DataView from "./DataView";
import { MoveSignIn } from "./MoveSignIn";
import { ScoreEntry } from "./ScoreEntry";
import { HEADER_SLOT_ID } from "./AppHeader";

afterEach(cleanup);

const PARS = Array(18).fill(4);
const SI = Array.from({ length: 18 }, (_, i) => i + 1);

const players = [
  { player_id: "p1", name: "Aaron J", team: "A", handicap_index: 8.1, auth_uid: "u1", auth_provider: "google" },
  { player_id: "p2", name: "Paul W", team: "B", handicap_index: 14.2 },
];
const courses = [{
  id: "c1", name: "Treetops", par: 72, hole_pars: PARS, hole_handicaps: SI,
  tee_boxes: [{ name: "White", slope: 113, rating: 72, par: 72 }],
}];
const tRounds = [{ round_number: 1, course_id: "c1", date: "2026-07-16", tee_time: "8:30", format: "fourball" }];
const teams = { A: { id: "A", name: "Irons", color: "#123456", accent: "#123456" }, B: { id: "B", name: "Drivers", color: "#654321", accent: "#654321" } };
const teamNames = { A: "Irons", B: "Drivers" };
const noop = () => {};
const asyncNoop = async () => {};

// A screen that throws takes the render down, so `render` not throwing IS the
// assertion. Asserting on the container as well keeps it from reading as a
// test with no expectation.
const mounts = (el) => {
  const { container } = render(el);
  expect(container).toBeTruthy();
};

describe("Trip Info", () => {
  it("renders a planned trip", () => {
    mounts(<TripInfo
      tournamentName="The Bourbon Cup" tournamentLocation="Gaylord, MI"
      house={{ name: "The Lodge", url: "https://vrbo.com/1234" }}
      schedule={[{ round: 1, date: "2026-07-16", course: courses[0] }]}
      dates={{ start: "2026-07-16", end: "2026-07-19" }}
      isDirector={false}
    />);
  });
  it("renders a tournament nobody has scheduled yet", () => {
    // The state a director sees in February, and the one nobody develops in.
    mounts(<TripInfo tournamentName="The Bourbon Cup" schedule={[]} dates={{}} />);
  });
});

describe("Players", () => {
  it("renders the field with a round CH column each", () => {
    mounts(<PlayersView
      tPlayers={players} teams={teams} rounds={[1]} tRounds={tRounds} courses={courses}
      roundLocks={{}} hcpOverrides={{}} teeAssignments={{}}
    />);
  });
  it("renders a tournament with no roster and no rounds", () => {
    // February. Both teams still draw their headers — an empty screen would
    // say the tab was broken rather than that nobody has been entered.
    mounts(<PlayersView
      tPlayers={[]} teams={teams} rounds={[]} tRounds={[]} courses={[]}
      roundLocks={{}} hcpOverrides={{}} teeAssignments={{}}
    />);
  });
});

describe("Budget", () => {
  it("renders priced lines", () => {
    mounts(<BudgetAdmin
      lines={[
        { id: "b1", category: "lodging", detail: "The Lodge", amount: 4800, basis: "total" },
        { id: "b2", category: "golf", detail: "", amount: 90, basis: "per_man" },
        { id: "b3", category: "retired_category", amount: 50 },
      ]}
      playerCount={16} charged={12800} duesAmount={800}
      onSaveLine={asyncNoop} onDeleteLine={asyncNoop} notify={noop}
    />);
  });
  it("renders before anything has been budgeted", () => {
    mounts(<BudgetAdmin lines={[]} playerCount={0} charged={0} duesAmount={0}
      onSaveLine={asyncNoop} onDeleteLine={asyncNoop} notify={noop} />);
  });
});

describe("Ledger", () => {
  it("renders balances, including an overpayment", () => {
    mounts(<LedgerAdmin
      tPlayers={players} teams={teams} duesAmount={800}
      payments={[
        { id: "l1", player_id: "p1", amount: 400, date: "2026-05-01", method: "venmo" },
        { id: "l2", player_id: "p1", amount: 500, date: "2026-06-01", method: "cash" },
      ]}
      onSaveDues={asyncNoop} onLogPayment={asyncNoop} onDeletePayment={asyncNoop}
      onSetPlayerDues={asyncNoop} notify={noop}
    />);
  });
  it("renders a tournament with no ledger at all", () => {
    // duesAmount 0 means there is no ledger; the card disappears everywhere.
    mounts(<LedgerAdmin tPlayers={players} teams={teams} duesAmount={0} payments={[]}
      onSaveDues={asyncNoop} onLogPayment={asyncNoop} onDeletePayment={asyncNoop}
      onSetPlayerDues={asyncNoop} notify={noop} />);
  });
});

describe("Side bets", () => {
  it("renders open and settled bets", () => {
    mounts(<SideBets
      players={players} user={players[0]} authUid="u1" teams={teams}
      bets={[
        { id: "s1", from_player_id: "p1", to_player_id: "p2", amount: 20, terms: "Front nine", settled: false },
        { id: "s2", from_player_id: "p2", to_player_id: "p1", amount: 5, terms: "", settled: true },
      ]}
      onAddBet={asyncNoop} onDeleteBet={asyncNoop} onSettleBet={asyncNoop} confirm={asyncNoop}
    />);
  });
  it("renders with no bets", () => {
    mounts(<SideBets players={players} user={players[0]} authUid="u1" teams={teams} bets={[]}
      onAddBet={asyncNoop} onDeleteBet={asyncNoop} onSettleBet={asyncNoop} confirm={asyncNoop} />);
  });
});

describe("CTP prompt", () => {
  it("renders an untagged pin", () => {
    mounts(<CtpPrompt holeNumber={7} players={players} teams={teams}
      leader={null} leaderName="" outOfOrder={null}
      onSave={asyncNoop} onPass={asyncNoop} onClose={noop} />);
  });
  it("renders a standing tag from a group playing behind", () => {
    // Both tee orders present, which is what lets a tie be offered to the
    // group that played first — see lib/ctp.
    mounts(<CtpPrompt holeNumber={7} players={players} teams={teams}
      leader={{ player_id: "p2", distance_ft: 7, approved: false, tagged_group_order: 3 }}
      leaderName="Paul W"
      outOfOrder={{ leaderOrder: 3, label: "Group 4" }}
      leaderOrder={3} myOrder={1}
      onSave={asyncNoop} onPass={asyncNoop} onClose={noop} />);
  });
});

describe("Director panels", () => {
  it("renders the player activity panel", () => {
    mounts(<PlayerActivityPanel tPlayers={players} />);
  });
  it("renders nothing at all for an empty roster", () => {
    const { container } = render(<PlayerActivityPanel tPlayers={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe("Sync banner", () => {
  it("draws nothing while writes are landing", () => {
    // The whole design: no healthy state. A strip that is always there is
    // furniture nobody reads.
    const { container } = render(<SyncBanner />);
    expect(container.firstChild).toBeNull();
  });
  it("draws a refusal, which is the state that needs somebody to act", () => {
    const tracker = {
      state: () => ({ pending: 0, kinds: {}, since: null, refused: 1, refusedKinds: { bc_hole_scores: 1 } }),
      subscribe: (fn) => { fn({ pending: 0, kinds: {}, since: null, refused: 1, refusedKinds: { bc_hole_scores: 1 } }); return () => {}; },
    };
    render(<SyncBanner tracker={tracker} />);
    expect(document.body.textContent).toContain("did not save");
  });
});

describe("Data tab", () => {
  const common = {
    tPlayers: players, matches: [], holeData: {}, tRounds, courses,
    hcpOverrides: {}, teeAssignments: {}, roundLocks: {},
    teamNames, teams, myPlayerId: "p1",
    editions: [{ id: "bc_2026", year: 2026, name: "The Bourbon Cup 2026" }],
    activeYear: 2026,
  };
  it("renders the running year", () => {
    // Lazy-loaded, so a broken import here cannot fail anywhere else first.
    mounts(<DataView {...common} />);
  });
  it("renders a demo edition, where the live fold is switched off", () => {
    mounts(<DataView {...common} isDemo />);
  });
  it("renders an edition with no cards in it yet", () => {
    mounts(<DataView {...common} tPlayers={[]} tRounds={[]} courses={[]} editions={[]} />);
  });
});

describe("Move to a new sign-in", () => {
  it("renders folded away, which is how most people will never see it", () => {
    const { container } = render(<MoveSignIn notify={noop} />);
    expect(container.textContent).toContain("Move to a New Sign-In");
  });
  it("renders the explanation once opened", () => {
    // The offer half of the move-code pair. The claim half lives on the
    // claim screen; see lib/authPairing.
    const { container, getByText } = render(<MoveSignIn notify={noop} />);
    fireEvent.click(getByText("Move to a New Sign-In"));
    expect(container.textContent).toContain("invite code");
  });
});

// ── The scoring screen ──────────────────────────────────────────────
// The one screen the whole tournament is entered through, and the one that
// shipped DEAD ON TAP: `cardState(match, sig, withdrawn)` sat five lines
// above `const withdrawn = useMemo(…)`, which is a temporal dead zone, not a
// style question — `const` hoists the binding without the value, so every
// render that had a match to score threw ReferenceError and the tab was the
// error boundary. Lint was clean, the build was clean, and 1279 unit tests
// were green, because none of them rendered it.
//
// It is exported out of App.jsx for this test and nothing else. The round
// below is the shape it went wrong on: the closing Team Best Ball, sixteen
// men in ONE match spanning four tee waves, sealed. That is the format whose
// match is not a foursome, so it is also the only one that exercises
// scoringUnits — and it needs a MATCH to be present at all, which is exactly
// why an empty round hid the crash.
describe("Scoring", () => {
  const field = Array.from({ length: 16 }, (_, i) => ({
    player_id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    team: i < 8 ? "A" : "B",
    handicap_index: 6 + i * 0.7,
    ...(i === 0 ? { auth_uid: "u1" } : {}),
  }));
  const pids = field.map(p => p.player_id);
  const teamA = pids.slice(0, 8);
  const teamB = pids.slice(8);
  // Four waves of four, teammates riding together — groupsByTeam, which Team
  // Best Ball is the one format to set.
  const waves = [
    [...teamA.slice(0, 4)], [...teamB.slice(0, 4)],
    [...teamA.slice(4)], [...teamB.slice(4)],
  ];
  const bestBallRound = {
    round_number: 4, course_id: "c1", date: "2026-07-19",
    tee_time: "8:00|8:10|8:20|8:30", format: "team_best_ball",
    sealed: true, reveal_through: 0,
    counting_scores: { holes: [...Array(9).fill(6), ...Array(9).fill(7)] },
  };
  const match = { id: "m4", round: 4, teamA, teamB, tournament_id: "bc_test" };
  const scoring = (over = {}) => ({
    user: { ...field[0], isDirector: false },
    matches: [match], holeData: {}, onSaveHole: asyncNoop,
    tPlayers: field, courses, tRounds: [bestBallRound], notify: noop,
    teams, hcpOverrides: {}, teeAssignments: {}, roundLocks: {},
    rounds: [1, 2, 3, 4], currentRound: 4, groups: { 4: waves },
    ctpData: {}, onSetCtp: asyncNoop, onConfirmCtp: asyncNoop,
    buyIns: {}, cardSigs: [], onSignCard: asyncNoop,
    onAttestCard: asyncNoop, onUnsignCard: asyncNoop,
    ...over,
  });

  it("renders the sealed closing round for a player in it", () => {
    mounts(<ScoreEntry {...scoring()} />);
  });

  // ── Who a sealed round will let you walk to ───────────────────────
  // The picker exists so a DIRECTOR can score a group they are not in, and on
  // the closing round that is four tee times deep — which put every score in
  // the sealed round four taps from a man who is also playing in it.
  //
  // The waves here are teammates, which is what a team round's draw is: 8:00
  // and 8:20 are Team A, 8:10 and 8:30 are Team B, and the reader is p1.
  describe("the seal, on the group picker", () => {
    const text = (props) => render(<ScoreEntry {...props} />).container.textContent;
    const director = { ...field[0], isDirector: true };

    it("gives a player no picker at all", () => {
      // Fifteen of the sixteen are in exactly one group and need no control to
      // find it. This is the half that was already true, and the half that has
      // to stay true — it is the whole answer to "can a player see the round".
      const t = text(scoring());
      expect(t).not.toContain("8:10");
      expect(t).not.toContain("8:20");
      expect(t).not.toContain("8:30");
    });

    it("keeps a player's screen to their own four", () => {
      const t = text(scoring());
      expect(t).toContain("Player 2");    // his own wave
      expect(t).not.toContain("Player 5");  // his side's other wave
      expect(t).not.toContain("Player 9");  // the other side
    });

    it("does not offer the other side's waves to a director AT ALL", () => {
      // The crown is not an exemption. These two waves are Team B's, and on a
      // concealing round they are not on the picker, not padlocked on it, and
      // not reachable from it.
      const t = text(scoring({ user: director }));
      expect(t).not.toContain("8:10");
      expect(t).not.toContain("8:30");
      expect(t).not.toContain("🔒");
    });

    it("still offers a director their own side's other wave", () => {
      // A team is never hidden from itself — the line every other surface in
      // the app draws. Checking your own side's card is not the result.
      const t = text(scoring({ user: director }));
      expect(t).toContain("8:00");
      expect(t).toContain("8:20");
    });

    it("lands a director on their own group, not on the first tee time", () => {
      const t = text(scoring({ user: director }));
      expect(t).toContain("Player 2");
      expect(t).not.toContain("Player 9");
    });

    it("has no confirm behind it, because there is nothing to confirm", async () => {
      // The door used to be a padlocked pill and a "Proceed". Tapping every
      // control the screen draws must never raise it, and must never put an
      // opponent's name on screen — walking to 8:20 is his own side's other
      // wave and is the whole of what the picker can still reach.
      const { container } = render(<ScoreEntry {...scoring({ user: director })} />);
      container.querySelectorAll("button").forEach((b) => fireEvent.click(b));
      await waitFor(() => expect(container.textContent).toContain("Player 5"));
      expect(document.body.textContent).not.toContain("intentionally hidden");
      [9, 10, 11, 12, 13, 14, 15, 16].forEach((n) => {
        expect(document.body.textContent).not.toContain(`Player ${n}`);
      });
    });

    it("is not opened by a director switching the seal off", () => {
      // The Formats tab refuses that switch on a live closing round now, and
      // `resolveSealed` refuses the stored value behind it — so a document
      // carrying `sealed: false` changes nothing here either.
      const open = { ...bestBallRound, sealed: false };
      const t = text(scoring({ user: director, tRounds: [open] }));
      expect(t).not.toContain("8:10");
      expect(t).not.toContain("8:30");
    });

    it("offers every wave on a round that is genuinely not sealed", () => {
      // A finished round a director unsealed — the one case the switch still
      // answers, and the one the imported years arrive in.
      const open = { ...bestBallRound, sealed: false, final: true };
      const t = text(scoring({ user: director, tRounds: [open] }));
      expect(t).toContain("8:10");
      expect(t).not.toContain("🔒");
    });

    it("offers every wave once the countdown has finished and the round is final", () => {
      // Sealed, fully revealed, and in the books. The round is over and
      // public; there is nothing left to protect and the picker goes back to
      // being a picker.
      const done = { ...bestBallRound, reveal_through: 18, final: true };
      const t = text(scoring({ user: director, tRounds: [done] }));
      expect(t).toContain("8:10");
      expect(t).not.toContain("🔒");
    });

    it("keeps the other side off it after the eighteenth until the round is final", () => {
      // The ceremony finishing is not the round going in the books — see
      // isConcealing in lib/reveal.
      const walked = { ...bestBallRound, reveal_through: 18 };
      const t = text(scoring({ user: director, tRounds: [walked] }));
      expect(t).not.toContain("8:10");
      expect(t).not.toContain("8:30");
    });

    it("draws no picker at all when the director's own side has one wave", () => {
      // Two waves, one per side. Filtered to his own, the row would be a
      // single pill naming the group he is already standing in.
      const twoWaves = [[...teamA.slice(0, 4)], [...teamB.slice(0, 4)]];
      const t = text(scoring({
        user: director,
        groups: { 4: twoWaves },
        tRounds: [{ ...bestBallRound, tee_time: "8:00|8:10" }],
      }));
      expect(t).not.toContain("8:00");
      expect(t).not.toContain("8:10");
    });
  });
  it("renders it for a director, who gets the group picker", () => {
    // The picker only exists when a match spans more than one unit, so this
    // is the branch scoringUnits was written for.
    mounts(<ScoreEntry {...scoring({ user: { ...field[0], isDirector: true } })} />);
  });
  it("renders for somebody who is not in the round at all", () => {
    // A spectator, or a man who withdrew. Resolves to no unit of his own and
    // falls back to the first — the path that must not read off undefined.
    mounts(<ScoreEntry {...scoring({ user: { player_id: "nobody", name: "Guest" } })} />);
  });
  it("renders a round with no draw yet, which is what hid the crash", () => {
    mounts(<ScoreEntry {...scoring({ matches: [], groups: {} })} />);
  });

  // ── A team round's card is the FOURSOME ───────────────────────────
  // cardComplete/missingForCard used to read the MATCH, which for every
  // other format is one foursome and for Team Best Ball is teamA + teamB —
  // the whole side across every tee time. A wave that had posted its own
  // eighteen was told it couldn't sign because a man on a DIFFERENT tee
  // time, same team or the other one, still had holes open, and the note
  // named him. The round was given no sign-off ritual at all rather than
  // scope it, which is the wrong end of the stick: the four men who walked
  // together kept a card between them like every other foursome, and the
  // eight-a-side match is a thing the engine computes, not a thing anybody
  // signs. It is a card per WAVE now (lib/cardSigs).
  //
  // The running ▲/▼ status under each hole is a different question and still
  // stands down: it is a score for the whole side, not this foursome, and
  // printing it is the result the Final Countdown exists to hold back.
  describe("a team round's card is the foursome", () => {
    const openRound = { ...bestBallRound, sealed: false };
    const fullCard = () => {
      const card = {};
      for (let h = 0; h < 18; h++) card[h] = 4;
      return card;
    };

    it("promotes to the sign CTA on the wave's own eighteen", () => {
      // p1's own wave finishes all eighteen; nobody else has posted a stroke.
      // The other three waves are no more this card's business than another
      // foursome's would be on any other round.
      const holeData = {};
      for (const pid of waves[0]) holeData[`${pid}_4`] = fullCard();
      const t = render(<ScoreEntry {...scoring({ holeData, tRounds: [openRound] })} />).container.textContent;
      expect(t).toContain("Complete — Sign Card");
      expect(t).not.toContain("Can't sign");
    });

    it("does not promote while the wave itself is short", () => {
      // Everybody in the round is finished EXCEPT one man in p1's own wave.
      const holeData = {};
      for (const pid of pids) holeData[`${pid}_4`] = fullCard();
      delete holeData[`${waves[0][3]}_4`];
      const t = render(<ScoreEntry {...scoring({ holeData, tRounds: [openRound] })} />).container.textContent;
      expect(t).toContain("Full Scorecard");
      expect(t).not.toContain("Complete — Sign Card");
    });

    // The card behind the button is the four men's, like any other format's.
    // The side's best seven of eight is an eight-man fact and it is read on
    // the Leaderboard; nobody in this foursome is signing for it.
    it("draws only the foursome on the card", () => {
      const holeData = {};
      for (const pid of pids) holeData[`${pid}_4`] = fullCard();
      const r = render(<ScoreEntry {...scoring({ holeData, tRounds: [openRound] })} />);
      fireEvent.click(r.getByText("Complete — Sign Card"));
      const sheet = r.baseElement.querySelector("[data-popup]");
      expect(sheet).toBeTruthy();
      const t = sheet.textContent;
      // The four who walked it, named in the header — and nobody from the
      // other three waves, on either side.
      expect(t).toContain("Player 1 / Player 2 / Player 3 / Player 4");
      for (let n = 5; n <= 16; n++) expect(t).not.toContain(`Player ${n}`);
      // And nothing that compares two sides: no side NET row, no running
      // MATCH line. The side's best seven of eight is an eight-man fact.
      expect(t).not.toContain("NET");
      expect(t).not.toContain("MATCH");
    });

    // ── The director, standing over somebody else's foursome ────────
    // He is the one who fixes a wrong number, and he cannot fix what he
    // cannot find. The card behind the button is whichever foursome the
    // screen is pointed at — his own, or the one he walked to with the crown
    // — never the sixteen-man match and never a different wave's.
    it("gives whoever is on screen that foursome's card, not another's", () => {
      const holeData = {};
      for (const pid of pids) holeData[`${pid}_4`] = fullCard();
      // A director on Team B, whose own wave is the second one off.
      const r = render(<ScoreEntry {...scoring({
        holeData, tRounds: [openRound],
        user: { ...field[8], isDirector: true },
      })} />);
      fireEvent.click(r.getByText(/Complete — Sign Card|Full Scorecard/));
      const t = r.baseElement.querySelector("[data-popup]").textContent;
      for (const pid of waves[1]) {
        expect(t).toContain(field[pids.indexOf(pid)].name);
      }
      // Not the wave that went off first, and not the other twelve.
      expect(t).not.toContain("Player 1 /");
      expect(t).not.toContain("Player 5");
    });

    it("shows no running match-status glyphs under the holes", () => {
      const holeData = {};
      for (const pid of waves[0]) {
        const card = {};
        for (let h = 0; h < 3; h++) card[h] = 4;
        holeData[`${pid}_4`] = card;
      }
      const t = render(<ScoreEntry {...scoring({ holeData, tRounds: [openRound] })} />).container.textContent;
      expect(t).not.toMatch(/[▲▼]/);
      expect(t).not.toContain("TIED");
    });
  });

  // ── The Nassau chips, from the reader's own side ──
  // Not a mount check. These three chips say WON or LOST and then said the
  // margin from TEAM A's side whoever was holding the phone, so a front nine
  // played out two down came back as "LOST 2 UP". scoring.result.test pins
  // the words; this pins that the screen is asking for them.
  // ── A hole the whole group skipped ──
  // Found on a demo card: holes 1-10 in, the 11th blank, 12 and 13 in, the
  // group on the 14th — and the screen said nothing. The strip's badge and
  // the can't-sign note BOTH only looked at holes somebody had scored, so the
  // one gap neither could see was the one nobody scored. Meanwhile the engine
  // skips an unscored hole, so FRONT / OVERALL / BACK were being computed
  // around a hole that was never played and presented as the state of a match.
  describe("a hole nobody in the group scored", () => {
    const four = [
      { player_id: "d1", name: "Dave R", team: "A", handicap_index: 0 },
      { player_id: "d2", name: "Marty K", team: "A", handicap_index: 0 },
      { player_id: "d3", name: "Tom F", team: "B", handicap_index: 0 },
      { player_id: "d4", name: "Wes L", team: "B", handicap_index: 0 },
    ];
    const bb = { id: "mg", round: 1, teamA: ["d1", "d2"], teamB: ["d3", "d4"], tournament_id: "bc_test" };
    const round = { round_number: 1, course_id: "c1", date: "2026-07-16", tee_time: "8:30", format: "best_ball" };
    const gapped = {};
    for (const p of four) {
      const card = {};
      for (let h = 0; h < 13; h++) { if (h === 10) continue; card[h] = 4; }   // hole 11 skipped
      gapped[`${p.player_id}_1`] = card;
    }
    const screen = (holeData) => render(<ScoreEntry {...scoring({
      user: { ...four[0], isDirector: false },
      matches: [bb], holeData, tPlayers: four, tRounds: [round],
      rounds: [1], currentRound: 1, groups: { 1: [["d1", "d2", "d3", "d4"]] },
    })} />).container.textContent;

    it("says the hole was not scored and the status is provisional", () => {
      const t = screen(gapped);
      expect(t).toContain("Hole 11 not scored");
      expect(t).toContain("status is provisional");
    });

    it("stays quiet on a clean round in progress", () => {
      const clean = {};
      for (const p of four) {
        const card = {};
        for (let h = 0; h < 13; h++) card[h] = 4;
        clean[`${p.player_id}_1`] = card;
      }
      const t = screen(clean);
      expect(t).not.toContain("not scored");
      expect(t).not.toContain("provisional");
    });
  });

  // ── Why the sign CTA is not there ──
  // A complete card promotes the Full Scorecard button into "Complete — Sign
  // Card", but only for somebody IN the match: a signature is a claim, and
  // signed_by is checked against that match's roster. A director scoring
  // another group's card entered the eighteenth score and got nothing — no
  // CTA and no reason, because the missing-holes note has nothing to say
  // about a card that is complete.
  describe("a complete card the reader cannot sign", () => {
    const two = [
      { player_id: "x1", name: "Hank B", team: "A", handicap_index: 0 },
      { player_id: "x2", name: "Gil A", team: "B", handicap_index: 0 },
    ];
    const solo = { id: "mx", round: 1, teamA: ["x1"], teamB: ["x2"], tournament_id: "bc_test" };
    const singles = { round_number: 1, course_id: "c1", date: "2026-07-16", tee_time: "8:30", format: "singles" };
    const full = { x1_1: {}, x2_1: {} };
    for (let h = 0; h < 18; h++) { full.x1_1[h] = 4; full.x2_1[h] = 5; }
    const screen = (user) => render(<ScoreEntry {...scoring({
      user, matches: [solo], holeData: full, tPlayers: two, tRounds: [singles],
      rounds: [1], currentRound: 1, groups: { 1: [["x1", "x2"]] },
    })} />).container.textContent;

    it("offers the CTA to a player in the match", () => {
      const t = screen({ ...two[0], isDirector: false });
      expect(t).toContain("Complete — Sign Card");
      expect(t).not.toContain("a player in this match signs it");
    });

    it("tells everybody else why they are not being offered it", () => {
      // A director scoring somebody else's group — the shape this was found in.
      const t = screen({ player_id: "someone-else", name: "Aaron J", isDirector: true });
      expect(t).not.toContain("Complete — Sign Card");
      expect(t).toContain("Card complete");
      expect(t).toContain("a player in this match signs it");
    });

    it("says nothing of the kind while holes are still missing", () => {
      // The other note owns that case; two of them at once would be noise.
      const partial = { x1_1: { ...full.x1_1 }, x2_1: { ...full.x2_1 } };
      delete partial.x2_1[6];
      const t = render(<ScoreEntry {...scoring({
        user: { player_id: "someone-else", name: "Aaron J", isDirector: true },
        matches: [solo], holeData: partial, tPlayers: two, tRounds: [singles],
        rounds: [1], currentRound: 1, groups: { 1: [["x1", "x2"]] },
      })} />).container.textContent;
      expect(t).not.toContain("Card complete");
    });
  });

  // ── The par-3 prompt, on the second group of the day ──────────────
  // The closest-to-the-pin popup is raised by a SESSION guard, and that guard
  // used to be keyed on the round and the hole alone. One device scores more
  // than one group — a director works down the draw, and the tab keeps its
  // state for as long as it is open — so the first card entered consumed the
  // guard for that pin and every group after it walked off it unasked. The
  // symptom is silence, which is the hardest kind to notice: nothing is drawn
  // wrong, a question simply never gets asked.
  //
  // A pin holds one CLAIM PER GROUP (lib/ctp), so the guard is now keyed by
  // the claim the card on screen would write.
  describe("the closest-to-the-pin prompt, across groups", () => {
    const four = [
      { player_id: "a", name: "Aaron J", team: "A", handicap_index: 0, auth_uid: "u1" },
      { player_id: "b", name: "Paul W", team: "B", handicap_index: 0 },
      { player_id: "c", name: "Ben T", team: "A", handicap_index: 0 },
      { player_id: "d", name: "Jim H", team: "B", handicap_index: 0 },
    ];
    // The first hole is the par 3, so it is also the hole the screen opens on.
    const shortCourse = [{ ...courses[0], hole_pars: [3, ...Array(17).fill(4)] }];
    const singles = { round_number: 1, course_id: "c1", date: "2026-07-16", tee_time: "8:30", format: "singles" };
    const m1 = { id: "m1", round: 1, teamA: ["a"], teamB: ["b"], tournament_id: "bc_test" };
    const m2 = { id: "m2", round: 1, teamA: ["c"], teamB: ["d"], tournament_id: "bc_test" };

    // Each opponent's ball is already on the card, so ONE tap finishes the
    // hole for that group — which is the incomplete→complete transition the
    // prompt fires on.
    const seeded = { b_1: { 0: 4 }, d_1: { 0: 4 } };

    // In the app `holeData` is a prop fed by a Firestore subscription, so a
    // tap is on screen before the next one is made. A fixed prop would leave
    // the second group's card looking untouched and prove nothing.
    function Harness(props) {
      const [holeData, setHoleData] = useState(seeded);
      return <ScoreEntry {...props} holeData={holeData}
        onSaveHole={async (pid, round, h, score) => setHoleData(d => ({
          ...d, [`${pid}_${round}`]: { ...(d[`${pid}_${round}`] || {}), [h]: score },
        }))} />;
    }

    // The − nudge is the only control on the scoring screen carrying a minus
    // sign, and one sits on every player card. Tapping it posts par-1, which
    // is a real score. Picking a numbered button by its text would collide
    // with the hole strip, where 1 through 18 are buttons too.
    const nudges = (root) => [...root.querySelectorAll("button")].filter(b => b.textContent === "−");
    // The popups portal to the body, so both the prompt and the crown's list
    // are outside the render container.
    const bodyButton = (text) => [...document.body.querySelectorAll("button")]
      .find(b => b.textContent === text);
    const prompting = () => document.body.textContent.includes("Closest to Pin");

    afterEach(() => { document.getElementById(HEADER_SLOT_ID)?.remove(); });

    it("asks the second group as well as the first", async () => {
      // The crown portals into the app header's slot, and it is the only way
      // to walk to another group — so the box has to be in the document.
      const slot = document.createElement("div");
      slot.id = HEADER_SLOT_ID;
      document.body.appendChild(slot);

      const { container } = render(<Harness {...scoring({
        user: { ...four[0], isDirector: true },
        matches: [m1, m2], tPlayers: four, courses: shortCourse, tRounds: [singles],
        rounds: [1], currentRound: 1, groups: { 1: [["a", "b"], ["c", "d"]] },
      })} />);

      // Aaron's card is the first on screen (team A above the divider), and
      // Paul's ball is already down: this tap finishes the group's par 3.
      fireEvent.click(nudges(container)[0]);
      await waitFor(() => expect(prompting()).toBe(true));

      // Nobody was close, which is an answer — and it closes the popup.
      fireEvent.click(bodyButton("No one in our group hit the green"));
      await waitFor(() => expect(prompting()).toBe(false));

      // Walk to the other group in the same round, the way a director does.
      fireEvent.click([...document.body.querySelectorAll("button")]
        .find(b => (b.getAttribute("aria-label") || "").includes("Score another group")));
      fireEvent.click([...document.body.querySelectorAll("button")]
        .find(b => b.textContent.includes("Ben T")));
      await waitFor(() => expect(container.textContent).toContain("Ben T"));

      // The same pin, a different group, and it has to be asked too.
      fireEvent.click(nudges(container)[0]);
      await waitFor(() => expect(prompting()).toBe(true));
    });
  });

  describe("the front / overall / back chips", () => {
    const two = [
      { player_id: "a", name: "Aaron J", team: "A", handicap_index: 0, auth_uid: "u1" },
      { player_id: "b", name: "Paul W", team: "B", handicap_index: 0 },
    ];
    const singles = { round_number: 1, course_id: "c1", date: "2026-07-16", tee_time: "8:30", format: "singles" };
    const solo = { id: "m1", round: 1, teamA: ["a"], teamB: ["b"], tournament_id: "bc_test" };
    // A takes the first three, halves the fourth, loses the last five — two
    // down at the turn, with the nine played out rather than closed. Then the
    // tenth, so the back and the overall are live and the front is not.
    const WINNERS = "AAA-BBBBBB";
    const holeData = { a_1: {}, b_1: {} };
    [...WINNERS].forEach((w, h) => {
      holeData.a_1[h] = w === "A" ? 3 : w === "B" ? 5 : 4;
      holeData.b_1[h] = w === "A" ? 5 : w === "B" ? 3 : 4;
    });
    const chips = (pid) => render(<ScoreEntry {...scoring({
      user: { ...two.find(p => p.player_id === pid), isDirector: false },
      matches: [solo], holeData, tPlayers: two, tRounds: [singles],
      rounds: [1], currentRound: 1, groups: { 1: [["a", "b"]] },
    })} />).container.textContent;

    it("tells the loser the nine went two DN, not two up", () => {
      const text = chips("a");
      expect(text).toContain("FRONT2 DN");
      expect(text).not.toContain("2 UP");
    });

    it("tells the winner it went two UP", () => {
      const text = chips("b");
      expect(text).toContain("FRONT2 UP");
      expect(text).not.toContain("2 DN");
    });

    it("says neither WON nor LOST to either of them", () => {
      // The chip is tinted and lettered in the winning team's colour, which
      // is the whole verdict — a golfer knows which of the two he is. The
      // words were a fifth of a three-chip row spent restating it.
      for (const pid of ["a", "b"]) {
        expect(chips(pid)).not.toMatch(/WON|LOST/);
      }
    });

    it("says the live nine from each man's own side", () => {
      // One hole of the back is in and A lost it: A is 1 down on it, B 1 up.
      expect(chips("a")).toContain("1 DN");
      expect(chips("b")).toContain("1 UP");
    });
  });
});

// ══════════════════════════════════════════════════════════════════
//  Singles — one screen, two matches
// ══════════════════════════════════════════════════════════════════
//
// A 1v1 match is two men and nobody plays a singles round in a twoball: the
// draw has always sent two matches off every tee (lib/groups.autoBuildGroups)
// and the four of them mark each other's cards. The Scoring tab drew the
// MATCH, so it showed two of that four and left the other pair to a second
// phone — two men entering the same group's holes, out of sight of each
// other. The unit is the tee group now, and each match is drawn in its own
// box under its own status bar.
describe("Scoring — a singles foursome", () => {
  const field = [
    { player_id: "s1", name: "Aaron J", team: "A", handicap_index: 10 },
    { player_id: "s2", name: "Dave S", team: "B", handicap_index: 10 },
    { player_id: "s3", name: "Ben T", team: "A", handicap_index: 10 },
    { player_id: "s4", name: "Shaun W", team: "B", handicap_index: 10 },
  ];
  const m3 = { id: "m3", round: 3, teamA: ["s1"], teamB: ["s2"] };
  const m4 = { id: "m4", round: 3, teamA: ["s3"], teamB: ["s4"] };
  const singlesRound = {
    round_number: 3, course_id: "c1", date: "2026-07-18",
    tee_time: "8:40", format: "singles",
  };
  // Seven holes in. Aaron has beaten Dave on every one of them; Ben and Shaun
  // have matched each other stroke for stroke.
  const card = (v) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i, v]));
  const holeData = {
    s1_3: card(4), s2_3: card(5),
    s3_3: card(4), s4_3: card(4),
  };
  const singles = (over = {}) => ({
    user: { ...field[0], isDirector: false },
    matches: [m3, m4], holeData, onSaveHole: asyncNoop,
    tPlayers: field, courses, tRounds: [singlesRound], notify: noop,
    teams, hcpOverrides: {}, teeAssignments: {}, roundLocks: {},
    rounds: [1, 2, 3], currentRound: 3,
    groups: { 3: [["s1", "s2", "s3", "s4"]] },
    ctpData: {}, onSetCtp: asyncNoop, onConfirmCtp: asyncNoop,
    buyIns: {}, cardSigs: [], onSignCard: asyncNoop,
    onAttestCard: asyncNoop, onUnsignCard: asyncNoop,
    ...over,
  });
  const text = (over) => render(<ScoreEntry {...singles(over)} />).container.textContent;

  it("puts the whole foursome on one screen", () => {
    const t = text();
    for (const p of field) expect(t).toContain(p.name);
  });

  // The point of the boxes. Two matches on one screen means two verdicts, and
  // each of them has to be findable as its own.
  it("says where BOTH matches stand", () => {
    const t = text();
    expect(t).toContain("Aaron J 7 UP");
    expect(t).toContain("TIED");
  });

  // ── The verdict names the leader, it is not from the reader's side ──
  // Every other verdict on this screen answers "am I up or down". This one
  // cannot: the man in the OTHER match of this foursome, and the director
  // scoring a group he is in neither half of, would both read a relative
  // verdict as their own. Dave loses by seven and the bar over his match
  // still says Aaron is seven up.
  it("reads the same on the loser's phone", () => {
    expect(text({ user: { ...field[1], isDirector: false } })).toContain("Aaron J 7 UP");
  });

  it("reads the same to the man in the other match", () => {
    expect(text({ user: { ...field[2], isDirector: false } })).toContain("Aaron J 7 UP");
  });

  // OVERALL is the bar's own primary text. The badge row that carried it as a
  // third chip is gone — one row cannot say which of two matches it is about.
  it("never prints an OVERALL chip", () => {
    expect(text()).not.toContain("OVERALL");
  });

  it("still carries the nines it is played over", () => {
    expect(text()).toContain("FRONT");
  });

  // ── The Full Scorecard behind the button ──────────────────────────
  // A card is a MATCH: the hole-won marks, the running line and the nine
  // results all compare one pair. Handed the foursome as four rows it would
  // draw Aaron against Shaun, who never played each other — so the popup
  // stacks a card per match instead.
  describe("the Full Scorecard", () => {
    // Read INSIDE the popup. The scoring screen is still mounted behind it
    // and already names all four men in its match boxes, so an assertion over
    // the whole container would pass whether the card carried one match or
    // two — which is the entire thing under test.
    const open = (over) => {
      const r = render(<ScoreEntry {...singles(over)} />);
      fireEvent.click(r.getByText("Full Scorecard"));
      const sheet = r.container.querySelector("[data-popup]");
      expect(sheet).toBeTruthy();
      return sheet.textContent;
    };

    it("carries both matches, not just the reader's", () => {
      const t = open();
      // Each card heads itself with its two sides and its own status.
      expect(t).toContain("Aaron J");
      expect(t).toContain("Dave S");
      expect(t).toContain("Ben T");
      expect(t).toContain("Shaun W");
    });

    // The popup's own title could only ever name one of the two.
    it("drops the match number from the title", () => {
      expect(open()).not.toContain("MATCH 3");
    });

    // A round with one match on screen is the card it always was.
    it("is one card when the round is undrawn", () => {
      const t = open({ groups: {} });
      expect(t).toContain("Aaron J");
      expect(t).toContain("Dave S");
      expect(t).not.toContain("Ben T");
      expect(t).not.toContain("Shaun W");
    });
  });

  // ── The sign sheet ────────────────────────────────────────────────
  // A man signs for HIS match — the claim is a claim about one pair, and
  // onSign is unmoved. What he reads before he does is the card the group
  // kept, and half of it belonging to two other men does not make it
  // somebody else's card.
  describe("the sign sheet", () => {
    // Every hole in for all four, so the button promotes.
    const all18 = (v) => Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i, v]));
    const done = { s1_3: all18(4), s2_3: all18(5), s3_3: all18(4), s4_3: all18(4) };
    // Portalled to <body>, like the turn card — `container` never sees it.
    const sheet = (over) => {
      const r = render(<ScoreEntry {...singles({ holeData: done, ...over })} />);
      fireEvent.click(r.getByText("Complete — Sign Card"));
      const el = r.baseElement.querySelector("[data-popup]");
      expect(el).toBeTruthy();
      return el.textContent;
    };

    it("shows the whole foursome's cards", () => {
      const t = sheet();
      expect(t).toContain("Aaron J");
      expect(t).toContain("Dave S");
      expect(t).toContain("Ben T");
      expect(t).toContain("Shaun W");
    });

    // "Sign Card" worked because there was one card and no question which. A
    // button saying it over a sheet holding somebody else's match asks a man
    // to put his name to something without saying what.
    it("names the match the button signs", () => {
      expect(sheet()).toContain("Sign Aaron J vs Dave S");
    });

    it("is still just Sign Card with one match on screen", () => {
      const t = sheet({ groups: {} });
      expect(t).toContain("Sign Card");
      expect(t).not.toContain("Ben T");
    });
  });

  // ── The turn card, at the 10th tee ────────────────────────────────
  // It goes up by itself once every man has all nine front holes in and the
  // screen lands on the 10th (components/TurnCard). The front nine has just
  // SETTLED, which is the one moment the match state is the reason anybody is
  // reading the numbers rather than a distraction from them.
  describe("the turn card", () => {
    // All nine in: Aaron beat Dave on every one, Ben and Shaun matched.
    const nine = (v) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, v]));
    const atTheTurn = {
      s1_3: nine(4), s2_3: nine(5),
      s3_3: nine(4), s4_3: nine(4),
    };
    // `baseElement`, not `container`: the turn card's Popup is portalled to
    // <body> (a fixed overlay inside the app shell is trapped in the shell's
    // stacking context — see the note on Toast in CLAUDE.md), so it is not
    // inside the render's own container at all.
    const turn = (over) => {
      const { baseElement } = render(<ScoreEntry {...singles({ holeData: atTheTurn, ...over })} />);
      return baseElement.textContent;
    };

    it("goes up on the 10th with the group's front nine", () => {
      const t = turn();
      expect(t).toContain("At the Turn");
      expect(t).toContain("On to the Back 9");
    });

    it("heads each match with its own verdict", () => {
      const t = turn();
      expect(t).toContain("Aaron J 9 UP");
      expect(t).toContain("FRONT");
    });

    // ── The seal ─────────────────────────────────────────────────────
    // Gross is what makes this popup safe on a concealing round — the screen
    // behind it already shows the group's gross on the score buttons. A
    // running match state is the one thing the reveal exists to hold back,
    // and putting it here would hand it to the man keeping the card an hour
    // before the room is together.
    it("withholds every verdict on a sealed round", () => {
      const t = turn({ tRounds: [{ ...singlesRound, sealed: true, reveal_through: 0 }] });
      expect(t).toContain("At the Turn");
      expect(t).toContain("On to the Back 9");
      expect(t).not.toContain("9 UP");
      expect(t).not.toMatch(/FRONT \d|BACK \d/);
    });

    // The bar on the screen BEHIND it stands down the same way, and says so
    // rather than going blank. This screen is handed raw holeData on purpose
    // — somebody has to write the numbers down — so nothing about the seal is
    // automatic here.
    it("seals the match box's own header too", () => {
      const t = turn({ tRounds: [{ ...singlesRound, sealed: true, reveal_through: 0 }] });
      expect(t).toContain("SEALED");
      expect(t).not.toContain("Aaron J 9 UP");
    });
  });

  // A singles round nobody has drawn has no second match to put on screen,
  // and pairing one out of the roster would be inventing a draw.
  it("falls back to the match when the round is undrawn", () => {
    const t = text({ groups: {} });
    expect(t).toContain("Aaron J");
    expect(t).toContain("Dave S");
    expect(t).not.toContain("Ben T");
    expect(t).not.toContain("Shaun W");
  });
});
