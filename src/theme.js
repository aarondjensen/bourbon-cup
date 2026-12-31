// ─── BOURBON CUP THEME ───
// `BC` is mutated in place when the user toggles dark/light mode. The mutation
// pattern (vs. swapping the reference) is intentional: every component holds
// a stale closure over `BC` from when the module loaded, but since they all
// point to the SAME object, mutating its keys updates every consumer at once.
// React picks up the visual change because the App-level `darkMode` state
// transition triggers a top-level re-render that propagates down — children
// re-read the now-updated BC values inline in JSX.
//
// Borrowed from the MNQ pattern: getTheme(mode) → applyTheme(mode) mutates K.
// ─── BOURBON CUP THEME ───
// Design philosophy — "traditional clubhouse, not all-bourbon-everywhere".
// The earlier palette tinted every surface (bg, card, inputs, borders, text)
// with the same warm-brown family, which read as muddy/monochromatic. The
// revised approach: keep the chrome NEUTRAL (warm-cream paper in light,
// cool slate in dark) and reserve bourbon amber for the actual accents —
// active buttons, section headers, score-button selection, toast,
// triangle indicators. Result: amber stops blending into its surroundings
// and starts reading as the brand signature it's meant to be.
//
// Light mode is built like a vintage scorecard — soft linen-cream paper,
// near-black ink for primary text, gentle neutral grays for borders. The
// warmth in the bg is subtle (NOT yellow) so the amber accent doesn't
// fight it. Dark mode goes cool-charcoal (think aged-leather binding seen
// from a low-light angle) so amber reads as gold instead of beige.
// ─── BOURBON CUP THEME — Gold (Blackout) default ───
// Tournament chrome is a true-neutral black base with a sharp gold-amber
// primary accent ("amber") and a bourbon-brown secondary ("gold"). This
// is the CONSTANT Bourbon Cup identity. Per-team colors are NOT baked in
// here — they are extracted from each team's uploaded logo at setup time
// (see lib/logoBrand.js) and layered on via the brand config below
// (teamA/teamB tokens). Swap teams year to year; this chrome stays put.
// Light mode is a crisp near-white; dark mode is the black shown in the
// Gold mockup. The key name "amber" now genuinely holds amber.
// ── Brand-driven accents ──────────────────────────────────────────
// Neutral chrome (bg/card/inp/bdr/text) is fixed per mode. The ACCENTS
// are tournament-configurable: each team's color is extracted from its
// uploaded logo at setup time (see lib/logoBrand.js) and stored in the
// branding doc. `brand` shape:
//   { tournamentAccent?: "#rrggbb",
//     teamA?: { color: "#rrggbb" }, teamB?: { color: "#rrggbb" } }
// Any field omitted falls back to a built-in default, so the app is
// fully functional before anything is configured — the defaults
// reproduce today's look (Mash green for team A, a teal for team B,
// and the existing primary accent for chrome).
import { TEAM_A, TEAM_B } from "./constants";

const _clampC = (n) => Math.max(0, Math.min(255, Math.round(n)));
const _hxC = (n) => _clampC(n).toString(16).padStart(2, "0");
const _rgbC = (hex) => {
  const h = String(hex).replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
// Darker variant for gradients / hover / deep-fills. Kept in sync with
// lib/logoBrand.js so the theme and the extractor agree on shades.
export const dimHex = (hex, f = 0.62) => {
  const [r, g, b] = _rgbC(hex);
  return `#${_hxC(r * f)}${_hxC(g * f)}${_hxC(b * f)}`;
};
// Brighter variant — the inverse of dimHex, same multiply-the-channels math,
// so hue and saturation are preserved and only the value moves. This is the
// ONE knob for "how bright is the palette": team accents, their dim shades
// (derived from the lifted accent, so they track it) and the neutral grays
// all run through the same factor, which is why they stay in step with each
// other when it changes.
export const liftHex = (hex, f = 1.2) => {
  const [r, g, b] = _rgbC(hex);
  return `#${_hxC(r * f)}${_hxC(g * f)}${_hxC(b * f)}`;
};
// ── Contrast ─────────────────────────────────────────────────────
// WCAG relative luminance and contrast ratio. Here so the palette can hold
// itself to a readable level rather than leaving it to be eyeballed.
const _srgbC = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const luminance = (hex) => {
  const [r, g, b] = _rgbC(hex);
  return 0.2126 * _srgbC(r) + 0.7152 * _srgbC(g) + 0.0722 * _srgbC(b);
};
export const contrast = (a, b) => {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

// Walk a color toward black until it clears `target` against `bg`, and leave
// it alone if it already does. A FIXED darkening factor can't do this job:
// the two team colors need x0.76 and x0.70 to reach the same ratio, because
// green and teal carry very different luminance per unit of RGB. Stepping to
// a contrast target instead of a factor is also what keeps this correct for
// a logo colour nobody has uploaded yet.
export function shadeToContrast(hex, bg, target = 4.5) {
  if (contrast(hex, bg) >= target) return hex;
  for (let f = 0.98; f >= 0.06; f -= 0.02) {
    const c = dimHex(hex, f);
    if (contrast(c, bg) >= target) return c;
  }
  return dimHex(hex, 0.06);
}

// Low-alpha wash for glows / tinted backgrounds.
export const glowHex = (hex, a = 0.16) => {
  const [r, g, b] = _rgbC(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

// Augments a base palette in place with per-team tokens (and an optional
// tournament-accent override), then returns it.
// AA for normal text. The accents this applies to are used at 10-11px in
// places — the F9/B9 results, the team name over each cup total, the "SAVING…"
// line under the admin form — so the large-text 3:1 allowance doesn't cover
// them.
const TEXT_CONTRAST = 4.5;

function withBrand(mode, brand, base) {
  const glowA = mode === "light" ? 0.14 : 0.20;
  // Fallback team colors live in ONE place — the TEAM_A/TEAM_B definitions in
  // constants.js. When a branding doc supplies a color, the dim/glow shades
  // are derived from it; otherwise we use the exact deep-color/glow from
  // constants so the un-branded look is pixel-identical to the original.
  const brandA = brand?.teamA?.color;
  const brandB = brand?.teamB?.color;
  // A brand-supplied color is lifted here rather than at extraction time so
  // the stored branding doc keeps the logo's true color and only the DISPLAY
  // is brightened. The defaults are already lifted in constants.js (they have
  // to be — components read TEAM_A.accent directly), so they must not be run
  // through liftHex a second time here.
  const rawA = brandA ? liftHex(brandA) : TEAM_A.accent;
  const rawB = brandB ? liftHex(brandB) : TEAM_B.accent;
  // The lift above is what makes a team color read on a black page — and it
  // is exactly what stops it reading on a white one. Carried into light mode
  // unchanged, the two accents measured 2.80:1 and 2.35:1 against #fafaf9:
  // under the 3:1 floor for even large text, on the colors that carry team
  // names, F9/B9 results and the running match status. Light mode therefore
  // takes the same hue walked down until it clears AA for normal text, since
  // some of what it colors is 10-11px. Dark mode is untouched.
  const onLight = (hex) => shadeToContrast(hex, base.bg, TEXT_CONTRAST);
  const aCol = mode === "light" ? onLight(rawA) : rawA;
  const bCol = mode === "light" ? onLight(rawB) : rawB;
  base.teamA = aCol;
  base.teamB = bCol;
  // Dim and glow stay derived from the UN-shaded color: the first is a deep
  // fill that sits behind light text and is already darker than either
  // accent, the second a low-alpha wash where contrast doesn't arise. Only
  // the accent — the one that gets used as ink — needed moving.
  base.teamADim  = brandA ? dimHex(rawA)         : TEAM_A.color;
  base.teamAGlow = brandA ? glowHex(rawA, glowA) : TEAM_A.glow;
  base.teamBDim  = brandB ? dimHex(rawB)         : TEAM_B.color;
  base.teamBGlow = brandB ? glowHex(rawB, glowA) : TEAM_B.glow;
  // Optional override of the neutral tournament accent (chrome). When
  // omitted, the existing amber/green primary accent is kept as-is, so
  // adopting this is visually a no-op until a tournament is configured.
  if (brand?.tournamentAccent) {
    base.amber = brand.tournamentAccent;
    base.amberDim = dimHex(brand.tournamentAccent);
    base.amberGlow = glowHex(brand.tournamentAccent, glowA);
  }
  // ── Amber, twice, and only in light mode ────────────────────────
  // Amber is the one token in this palette that is BOTH a fill and an ink —
  // it is the selected score button AND the label under it — and on a
  // near-white page it cannot be both. Text on #fafaf9 wants a dark amber;
  // a fill carrying ON_AMBER's near-black wants a light one. Walking a
  // single value between those two poles, the best any amber manages is
  // 4.36:1 in each direction: under AA both ways, which is the worst of the
  // available answers.
  //
  // So light mode gets two. `amber` is untouched — every fill, chip, rule
  // and border keeps the exact colour it has today, and ON_AMBER still
  // reads 5.85:1 on it — and `amberInk` is that same hue walked down until
  // text clears AA (#b8801a → #906414, 3.27:1 → 5.00:1 on the page). Dark
  // mode sets the two equal, because #e0a93c on black is already 9.34:1 as
  // ink and 9.44:1 under ON_AMBER; there is nothing there to fix and
  // nothing to change.
  //
  // Measured against `inp`, not `bg`: it is the darkest surface in light
  // mode, and amber genuinely lands on it — the handicap-override field in
  // the player editor is an amber-on-inp input. Clearing AA there clears it
  // on the page and the card too, which is where the rest of it sits.
  //
  // Derived after the tournament override above so a configured accent gets
  // the same treatment the built-in one does.
  base.amberInk = mode === "light"
    ? shadeToContrast(base.amber, base.inp, TEXT_CONTRAST)
    : base.amber;
  return base;
}

export const getBCTheme = (mode, brand = null) => {
  if (mode === "light") {
    return withBrand("light", brand, {
      bg: "#fafaf9",        // crisp near-white page
      card: "#ffffff",      // pure white card surface
      inp: "#f0f0ee",       // light neutral gray (input/inactive)
      thumb: "#ffffff",     // the raised half of a segmented track (see below)
      hover: "#e7e7e4",
      bdr: "#dcdcd9",       // soft neutral border
      t1: "#16161a",        // near-black ink
      t2: "#5c5c62",        // medium neutral
      t3: "#93939a",        // muted neutral
      // PRIMARY ACCENT — bourbon amber (Blackout/Gold). This is the FILL
      // value; text in amber uses the derived `amberInk` (see withBrand).
      amber: "#b8801a",
      amberGlow: "rgba(184,128,26,0.14)",
      amberDim: "#8a5f10",  // deeper amber (gradients, hover-state)
      gold: "#8a5a2b",      // SECONDARY ACCENT — bourbon brown (login title, trophy glow)
      goldGlow: "rgba(138,90,43,0.10)",
      danger: "#c1272d",    // traditional deep red
      // Burnt orange. Unlike amber this one is only ever INK — every call
      // site is a `color:` — so it can just be dark enough to read, no
      // second token needed.
      //
      // Measured on the surface it actually sits on rather than the one it
      // was assumed to: the can't-sign note on Scoring lays its 8% wash over
      // the PAGE, not over a card, and the page is the darker of the two.
      // #b6520c was picked against the card and reads 4.32:1 where the note
      // really is. #af4f0c is 4.59:1 there, 5.09 on the page, 5.32 on a card.
      warn: "#af4f0c",
      // ── The selected score chip ──
      // The page, inverted — but pulled back off the extreme. At full t1 the
      // chip was near-black on a white page at 17:1, which reads as an alert
      // rather than a tick. This is a charcoal: still unmistakably the
      // loudest thing on the card at 12:1 for the digit and 12.5:1 against
      // the card, without shouting.
      sel: "#33333a",
      // The birdie circle drawn on that chip, which is why it is a BRIGHT
      // red on the LIGHT palette. The chip is the page turned over, so
      // everything on it wants the ink of the other mode: a deep red would
      // vanish into a charcoal. 3.60:1 on it, past the 3:1 a ring needs.
      birdieRed: "#ef5350",
      green: "#047857",     // generic positive (distinct from brand accent)
      // Handicap blue — matches MNQ's K.hcpBlue exactly so users
      // moving between the two apps see consistent visual language for
      // handicap strokes / stroke dots / (CH) labels. Tailwind blue-500.
      hcpBlue: "#3b82f6",
    });
  }
  // dark (default) — Mash logo "black bg + green flag" inspired
  return withBrand("dark", brand, {
    bg: "#0a0a0b",          // true neutral black (Blackout/Gold)
    card: "#161618",        // elevated panel
    inp: "#1d1d20",         // sunken input
    // The raised half of a segmented track. It is NOT `card`: the track it
    // sits in is `inp`, and card is only 5 steps off that — the selected tab
    // would have to be read rather than seen. Lifted past `hover` until it
    // separates at arm's length in daylight, which is where this app is used.
    thumb: "#33333a",
    hover: "#26262a",
    bdr: "#2a2a2e",         // neutral border
    t1: "#f5f4f2",          // crisp off-white
    // t2/t3 are the app's "primary gray" — the app-header caption, the
    // inactive bottom-nav tabs, the trailing side's player names on the
    // leaderboard. Lifted by the same 1.2 the team colors are (was #a0a0a6 /
    // #6a6a70) so the chrome brightened in step with the accents instead of
    // receding behind them. t1 is deliberately NOT lifted: at #f5f4f2 the
    // same factor just clamps to pure white and loses the off-white warmth.
    t2: "#c0c0c7",          // neutral medium gray
    t3: "#7f7f86",          // muted neutral gray
    amber: "#e0a93c",       // PRIMARY ACCENT — sharp gold-amber for dark
    amberGlow: "rgba(224,169,60,0.20)",
    amberDim: "#b8801a",
    gold: "#d4a843",        // SECONDARY ACCENT — bourbon brown
    goldGlow: "rgba(212,168,67,0.12)",
    danger: "#ef5350",
    // Burnt orange, and it has to be ORANGE — #f59e0b was hue 38° against
    // amber's 40°, which measures 1.01:1 side by side. Not "similar": the
    // same colour. On the dark Scoring screen the can't-sign strip sat two
    // rows above an amber score button and read as more amber chrome rather
    // than as a warning. The light palette never had this problem — its warn
    // is hue 25° and separates from its amber at 1.46:1 — so this is that
    // separation brought across: hue 26°, 1.40:1 apart, still 6.68:1 on the
    // page.
    warn: "#ef7215",
    // ── The selected score chip ── (see the light palette for the idea)
    // Softened the same way and for the same reason: pure #f5f4f2 on a black
    // page was 18:1, a headlight in a dark room and the brightest thing on a
    // screen used outdoors at dusk. This off-white keeps the digit at 14:1
    // and the chip at 12.9:1 against its card.
    sel: "#d9d9de",
    // DEEP red here, because this chip is the light one. Same inversion as
    // the light palette's, running the other way. 4.15:1 on it.
    birdieRed: "#c1272d",
    green: "#22c55e",
    hcpBlue: "#3b82f6",
  });
};

// Read saved preference (default: dark). Wrapped in try/catch so SSR or
// blocked-localStorage envs don't crash module load. Exported so App can
// seed its `darkMode` useState with the right initial value.
export const initialBCMode = (() => {
  try {
    return typeof window !== "undefined" && localStorage.getItem("bc_theme") === "light" ? "light" : "dark";
  } catch { return "dark"; }
})();

// `BC` is the live theme object. Mutated in place by applyBCTheme — never
// reassigned — so every component that imports it sees the same reference
// and reads up-to-date values inline in JSX after a top-level re-render.
export const BC = { ...getBCTheme(initialBCMode) };

// ── A style that survives the toggle ────────────────────────────
// "Reads up-to-date values INLINE in JSX" is the whole contract above, and a
// style object built once at module scope breaks it: it copies the values
// out of BC at import time and keeps them, so after a toggle it is painting
// the mode the app started in. It looks right on every fresh load, which is
// how it lived here for months — the failure needs somebody to change the
// theme without reloading, and then the Leaderboard's round header is
// near-white on cream.
//
// A component that reads BC when it renders is fine and needs none of this.
// This is for the shared style object several components spread, which has
// nowhere to be rebuilt.
//
// It hands back GETTERS rather than values, and that is not a flourish:
// React freezes any object passed as a `style` prop in development, so a
// style that refreshed itself by mutating in place threw
// "Cannot assign to read only property" the first time the theme changed
// after a render. Freezing an accessor leaves the accessor working, so a
// getter is the one shape that can still answer with the current palette
// after React has had it. Spreading calls them; so does React reading the
// prop.
//
// The build is cached and re-run only when the generation moves, so a style
// spread on every row of a list costs one object, not one per property.
// Keys are taken from the first build — a builder whose KEYS depend on the
// mode would need more than this, and none does.
//
// A theme-dependent string has no properties to define, so it stays a
// function of its own — see `hair` in DataView. `themeMutation.test.js` is
// what stops the next one being written as a constant.
let themeGeneration = 0;
export const themedStyle = (build) => {
  let cached = build();
  let builtAt = themeGeneration;
  const current = () => {
    if (builtAt !== themeGeneration) { cached = build(); builtAt = themeGeneration; }
    return cached;
  };
  const style = {};
  for (const key of Object.keys(cached)) {
    Object.defineProperty(style, key, { enumerable: true, get: () => current()[key] });
  }
  return style;
};

// Which mode the live BC currently holds. Kept beside applyBCTheme rather
// than on BC itself, so the palette object stays a bag of colours and nothing
// iterating it has to know to skip a string that is not one.
let currentMode = initialBCMode;

// ── One stored brand colour, resolved for display ─────────────────
// Exactly what withBrand does to a branding doc's colour, for callers that
// need it OUTSIDE a theme rebuild: lifted, because the stored value is the
// banner's true colour and only the display is brightened, and on a light
// page walked down until it clears contrast.
//
// The Data tab is the caller. It paints ten years of team colours on one
// screen (see editionAccent in DataView) and cannot rebuild the theme once
// per year to get them.
export const brandAccent = (hex) => {
  if (!hex) return null;
  const lifted = liftHex(hex);
  return currentMode === "light" ? shadeToContrast(lifted, BC.bg, TEXT_CONTRAST) : lifted;
};

export const applyBCTheme = (mode, brand = null) => {
  currentMode = mode;
  const next = getBCTheme(mode, brand);
  for (const key in next) BC[key] = next[key];
  // After BC, never before: the builders read it on their next property read.
  themeGeneration += 1;
};

// ── The typeface ──
// The family string, and only that. It was declared as a `const FONT` in four
// component files and typed out inline twenty-four more times, which is a lot
// of places to edit the day the tournament changes its type.
//
// The @font-face rules that BACK it are in index.html, not here, and that is
// deliberate rather than an oversight. This file used to append a <link> to
// fonts.googleapis.com at import time, which meant the font could not even be
// ASKED for until the bundle had downloaded and evaluated — so the app painted
// in the system sans and re-lettered a beat later, most visibly on the splash,
// whose title is the largest type in the app. A rule the browser can only find
// by running JavaScript is a rule it finds too late by construction; the one
// place it is early enough is the document itself. See the note there.
export const FONT = "'Montserrat', sans-serif";

// ── Ink on amber ──
// The one text/fill color that sits ON the amber and gold accents — active
// segmented tabs, primary buttons, the FRONT/BACK scorecard band, the
// theme-toggle knob. It is NOT a neutral rung: it does not flip with the
// mode, because the surface it sits on does not flip either. Amber is amber
// in light and dark, so its ink is this warm near-black in both.
//
// It lived as a private const in ui.jsx and as a bare "#0a0804" at thirty
// other call sites, which is the same thing as not having a name at all.
// Reach for this instead of typing the hex; if a surface needs different
// ink, that surface is not amber and this is the wrong token.
export const ON_AMBER = "#0a0804";

// ── Ink on everything else saturated ──
// ON_AMBER's sibling, and the one that never got a name: white, for ink that
// sits on a fill too dark or too saturated to take the near-black — the
// team-coloured hole navigator, an active tab, a skin-winning cell, the
// danger button. It was "#fff" at two dozen call sites.
//
// Neither of these flips with the mode, and for the same reason: the surface
// under them doesn't either. Which of the two you want is decided by the FILL,
// never by the theme.
export const ON_ACCENT = "#ffffff";

// ── The header brown ──
// One brown, for every bar that is a HEADER: the Matches / Skins section
// strip (ui's Banner) and the hole banner over Scoring, plus the current
// hole chip that matches it. White text, in both modes.
//
// It used to be three different browns depending on where you were standing.
// The section strip took `amber` — #b8801a on a light page, #e0a93c on a
// dark one — and the hole banner took `amberDim`, which is #8a5f10 light and
// #b8801a dark. Four values, two of which are the same colour doing
// different jobs, and one of which (white on #e0a93c, 2.12:1) was barely
// text at all.
//
// A header bar has no reason to flip with the mode. Ink does — it has to
// stand off a page that goes from near-white to near-black, which is why
// `gold` and `amberInk` are different in each. A bar is its own surface, so
// one value can serve both, and then the ink on it is settled once too.
//
// #9b6c16 is that value, walked down from the section strip's light brown
// until white cleared AA on it: 4.62:1 for the text, and the bar itself
// still reads as a distinct block against both pages (4.42:1 on the light
// one, 4.29:1 on the dark). It is not `amber` and is not meant to be —
// amber is the bright accent you tap, and it wears the near-black.
// Saturation nudged from #9b6c16 (75%) to 90% at the same lightness. On a
// near-black page a brown this dark has to earn its warmth from chroma or it
// reads olive — "muddy", next to the gold accent it shares a hue with. Every
// number it is built on is unmoved: white 4.61:1 on it, and the bar reads
// 4.30:1 against the dark page and 4.41:1 against the light one.
export const BROWN = "#a06a08";

// The header pair, named once. The hole banner over Scoring and the
// current-hole chip in the strip above it are the same fact said twice on
// one screen — "this is the hole you are on" — and they used to say it in
// different colours. Both read this, so the day one changes the other comes
// with it. It lives here rather than beside HoleNavigator because there is
// nothing component-shaped left in it: two palette constants.
export const HOLE_BANNER = { fill: BROWN, ink: ON_ACCENT };

// ── Type scale ──
// The app is styled entirely with inline objects, so before this existed
// every `fontSize:` was a hand-picked number. That produced seventeen
// distinct sizes between 7px and 40px — an unbroken 1px ladder from 7 to 17
// — and the same role kept landing on different rungs: the "COURSE" eyebrow
// label was 9px in one panel and 10px in the next, a player's name was 11,
// 12, 13 or 14 depending on which list you were looking at. A 1px step is
// invisible on its own and indistinguishable from a mistake, which is
// exactly what makes it drift: there was no rung to snap to.
//
// FS is that set of rungs. Nine steps, named for the ROLE rather than the
// number, because the rule the app is trying to hold is "same role, same
// size" — not "sizes come from a list". Pick the entry whose description
// matches what you're rendering; if none fits, the answer is almost never a
// new number, it's that the thing is one of these in disguise.
//
// Steps are 2px apart through the text range (8→16) — the smallest gap that
// reads as deliberate on a phone — then open up for display sizes where a
// 2px difference stops registering at all.
export const FS = {
  micro:    8, // dense grid cells, scorecard column heads, stroke dots, tiny badges
  label:   11, // all-caps eyebrows/section labels, hint + helper prose, meta lines
  small:   12, // list rows, secondary body copy, pill and segmented buttons
  body:    14, // form inputs, standard buttons, player names, card/dialog titles
  lead:    16, // key values, primary CTAs, panel and screen titles, icon buttons
  title:   20, // hero numerics, oversized nav glyphs
  hero:    26, // the active hole number
  display: 32, // team point totals, large empty-state icons
  jumbo:   40, // full-screen empty-state icons
};
// One functional constraint rides on this scale: a text input below 16px
// makes iOS Safari zoom the page on focus. Every field the user types free
// text into (the player modal, GHIN search, course search) is therefore at
// FS.lead, and stays there — condense those with padding, never by dropping
// a rung. The narrow numeric cells in the dense director-side grids are the
// deliberate exception: they are steppers you tap, not fields you type into,
// and 16px will not fit nine of them across a phone.

// ── Live per-team color accessors ──
// Single read surface for team colors. These read the live BC tokens (which
// applyBCTheme keeps in sync with the active branding doc), so a component
// never has to branch on team id inline or reach back into the constants.
// `teamColor` = the vivid accent, `teamColorDim` = the deep fill/background
// shade, `teamColorGlow` = the low-alpha wash.
export const teamColor     = (tid) => (tid === "A" ? BC.teamA     : BC.teamB);
export const teamColorDim  = (tid) => (tid === "A" ? BC.teamADim  : BC.teamBDim);
export const teamColorGlow = (tid) => (tid === "A" ? BC.teamAGlow : BC.teamBGlow);

// ── Alpha ladder ──
// Every BC token is 6-digit hex, so a wash is made by appending two more
// characters: `BC.amber + ALPHA.wash`. That freedom is why there were
// twenty-four different alpha levels in the app — eighteen on BC.amber
// alone — with no way to tell a considered value from a typo. 27% and 33%
// borders sat on adjacent elements; the same list used 6%, 13% and 20%
// dividers on different rows.
//
// Six rungs, each roughly 1.5–2× the last, which is about the smallest step
// that survives being painted over a card at 1px. The names describe
// STRENGTH; the roles listed are what each one is usually for, not a fence.
// A wash that has to be "between hair and line" is a wash that should pick
// one of them.
export const ALPHA = {
  wash:  "14", //  8% — an accent breathed onto a surface; content reads on top
  tint:  "26", // 15% — that surface switched on: selected row, active chip
  hair:  "33", // 20% — a divider inside one list; a placeholder mark
  line:  "55", // 33% — the edge of a thing: card, chip, input, button, bar
  panel: "88", // 53% — a translucent surface that still reads as a surface
  held:  "99", // 60% — ink pulled back on purpose (see `ink` below)
  soft:  "bf", // 75% — ink pulled back FAR ENOUGH TO READ (see LIVE_ALPHA)
};

// ── Black, for the two things black is for ──
// Drop shadows and modal backdrops were nine different rgba(0,0,0,…) values
// for ten uses — including 0.4 and 0.3 each spelled two ways, and one "#0009".
// They are black at an alpha, which is what the ladder above is for, so they
// use it: SHADOW under anything that floats, SCRIM behind anything modal.
// Neither is a theme colour — a shadow is the absence of light in both modes.
export const SHADOW = `#000000${ALPHA.line}`;  // 33%
export const SCRIM  = `#000000${ALPHA.held}`;  // 60%

// ── Settled vs in-play ink ──
// A result that's still moving is drawn lighter than one that's banked, so
// scanning a board separates "this is decided" from "this could change"
// before you read a single number. Appended as an alpha byte, which every BC
// color token supports since they're all 6-digit hex.
// 75%, not the 60% the scrim uses. At 60% an in-play team colour composited
// onto its card measured 2.33:1 in light mode and 2.96:1 in dark — below the
// 3:1 floor on the single most-read thing on a live board, the status of a
// match still being played. 75% holds the "this is still moving" signal (a
// settled result reads 4.8:1 against an in-play 3.1:1 in light) while keeping
// both sides of that distinction legible. The scrim stays at 60%: it is a
// sheet of black over a page, and nothing has to be read THROUGH it.
export const LIVE_ALPHA = ALPHA.soft;
export const ink = (hex, settled) => (settled ? hex : `${hex}${LIVE_ALPHA}`);

// ── The selected-segment look ─────────────────────────────────────
// One definition of what "this one is selected" looks like, because the app
// has this control in five places at three sizes and every one of them used
// to draw its own: a raised thumb in a recessed field, with a short amber
// rule under the label.
//
// It replaced an amber-gradient fill with near-black ink on 2026-07-29. On
// the dark theme that fill read as gold; on the light theme's near-white page
// it read as tarnished bronze, and dark ink on a mid-tone brown was the
// muddiest contrast pair in the app. Shape now carries "selected" and amber
// carries only the accent — which is also what lets amber keep meaning
// something, since it is the override star, the CTP flag and the cup total
// everywhere else and cannot be all of those AND the tab chrome.
//
// `compact` is the 10px-label size used inline on a form row (the Admin
// round card's scoring and handicap toggles); the rule scales with it so a
// small pill doesn't wear a smudge.
export const segThumb = (on, { compact = false, sunken = false } = {}) => ({
  background: on ? BC.thumb : (sunken ? BC.inp : "transparent"),
  color: on ? BC.t1 : BC.t3,
  border: "none",
  borderRadius: compact ? 14 : 16,
  position: "relative",
  // The lift. A step off the ALPHA ladder above rather than a bespoke rgba —
  // it is a shadow, and a shadow is black at an alpha.
  boxShadow: on ? `0 1px 3px #000000${ALPHA.hair}` : "none",
});

// The field the thumb is raised out of. `compact` is the inline size, whose
// 2px of padding is what keeps a 10px-label row from growing a row taller.
export const segTrack = ({ compact = false } = {}) => ({
  display: "flex",
  background: BC.inp,
  borderRadius: 20,
  padding: compact ? 2 : 3,
  // Transparent rather than absent: it holds the track at the height a
  // bordered one would be, so two of these never disagree by a pixel.
  border: "1px solid transparent",
});

// ── The Save button ────────────────────────────────────────────────
// One rule, everywhere the app has a Save: **gold means there is something
// to save.** A form that already says exactly what the database says has
// nothing to commit, so its button is unlit — and a director scanning the
// Event tab can tell at a glance which of five cards they have actually
// touched, instead of reading five gold buttons that all mean nothing.
//
// It is a style, not a control, because the sites differ in every other
// respect: some sit in a card header, some beside an input, some across the
// foot of a sheet. Callers pass their own geometry and keep their own
// decision about `disabled` — the Access card, for one, stays clickable
// while unlit, because saving an empty box is how a password is removed.
//
// `compact` is the small pill used in an Admin card header; the default is
// the larger button that sits beside a field or under a form. The border is
// always drawn — transparent while lit, since the fill is its own edge — so
// the button does not change size the moment it lights and nudge the row.
export const saveBtn = (dirty, { compact = false } = {}) => ({
  flexShrink: 0,
  whiteSpace: "nowrap",
  fontFamily: FONT,
  fontWeight: 800,
  fontSize: compact ? FS.label : FS.small,
  borderRadius: compact ? 6 : 8,
  padding: compact ? "6px 12px" : "0 18px",
  color: dirty ? ON_AMBER : BC.t3,
  background: dirty ? BC.amber : BC.inp,
  border: `1px solid ${dirty ? "transparent" : BC.bdr}`,
  cursor: dirty ? "pointer" : "default",
});

// ── Player-name text color ──
// Single source of truth for how player names read in rosters and lists.
// Brightening them updates every instance that routes through here. Uses the
// bright primary text token (BC.t1) — team identity is carried by stripes,
// grouping and team colors elsewhere, not by dimming the name itself.
// Reads live BC so it tracks the active theme.
export const playerNameColor = () => BC.t1;

// ── Why there is deliberately NO JS viewport measurement here ──────
// The obvious "modern" fix for a bottom bar that won't sit on the bottom is
// to measure window.visualViewport.height and size the app to it. On iOS
// that is actively WRONG in the one place it matters most: inside an
// INSTALLED home-screen app, visualViewport.height silently subtracts
// env(safe-area-inset-top). Measured on an iPhone 16 Pro (402x874pt) it
// reports 812 for a webview that is genuinely 874 — so the shell ends up
// short by exactly the height of the Dynamic Island, and a 62pt black band
// opens up under the nav. That was a real regression, not a theory.
//
// `position: fixed; inset: 0` on the app shell does NOT have that problem:
// the fixed containing block is the full webview in standalone mode, and
// mobile Safari re-pins fixed elements above its own toolbar for free. So
// the shell stays fixed, html/body/#root stay a plain 100%, and nothing in
// the layout ever asks JavaScript how tall the screen is.
//
// ── The one exception: the band an old home-screen icon leaves ─────
// index.html pins apple-mobile-web-app-status-bar-style to "black" so the
// webview starts BELOW the status bar and its bottom edge is the physical
// bottom of the screen. But iOS SNAPSHOTS that meta when the icon is added
// to the home screen, so an icon installed before that fix still runs the
// old "black-translucent" behaviour, and no redeploy can reach it — only
// deleting and re-adding the icon can. In that mode the page is pulled up
// to y=0 while the layout viewport keeps the SHORT height, so
// `position: fixed; bottom: 0` lands one status bar ABOVE the glass.
//
// Reported on an iPhone 17e (390x844pt, 47pt notch inset): the bottom nav —
// and the slide-up menu that sits on it — floated 47pt up, over a band of
// bare page background. (The band is painted at all because the root
// background propagates to the whole canvas, not just the layout viewport.)
//
// The two states tell themselves apart, no sniffing required: once iOS has
// reserved the status bar the top inset is 0, and when it hasn't the inset
// is exactly the height that fell off the bottom. Which is to say the two
// numbers AGREE in the state being corrected — they are one status bar,
// measured twice — so agreement is the test, not the smaller of the two:
//
//     short = screen.height - innerHeight
//     band  = short ≈ safe-area-inset-top ? safe-area-inset-top : 0
//
// This is not the banned measurement above. Nothing here asks how tall the
// app is: it reads ONE offset, corroborated by a second, which is 0px for a
// correctly installed icon, 0px in a browser tab, and 0px on anything that
// isn't the webview this describes.
//
// ── What this number is NOT for ───────────────────────────────────
// It is NOT an offset to push bottom-anchored elements down by. That was the
// original idea and it does not work, which three screenshots off a 17e settle:
//
//   band=0  the nav's box is 85pt tall, paints all 85pt, sits on the webview's
//           bottom edge, and the 47pt below it stays page-coloured.
//   band=47 the same box is moved down onto the glass and paints only 38pt.
//           85 - 47 = 38. The labels, 23pt up from a box bottom now level with
//           the glass, land in the missing 47 and are simply gone.
//
// Nothing an element does can paint below the layout viewport's bottom edge —
// the webview clips there, full stop. The band is painted by the ROOT
// background propagating to the canvas, and that is the only thing that can
// colour it. So this number has exactly two honest uses:
//
//   1. Nothing. The canvas colour covers the band whatever its size, with no
//      measurement at all — see bcGlobalCSS below. That is the actual fix.
//   2. Telling the bottom nav how much clearance it is ALREADY getting for
//      free. The band is real reserved screen between the labels and the home
//      indicator, so padding that duplicates it just makes the bar taller.
//
// Both are safe if this number is wrong, which is the point of moving it here
// from the layout: over-measure and the nav trims a little padding it could
// have kept, under-measure and it keeps a little it didn't need. Neither can
// clip a label or strand a row of cards.
export const VP_BAND = "var(--bc-vp-band, 0px)";

const measureVpBand = () => {
  if (typeof window === "undefined" || typeof document === "undefined") return 0;
  // Do NOT gate this on navigator.standalone existing. That was tried, to keep
  // the drop off Android and desktop installs, and it silently turned the drop
  // OFF on a phone that needed it: the property is not dependable as an "is
  // this iOS" marker, and where it is absent the media query below is the only
  // thing recognising an installed app at all. The result was the bare band
  // this whole mechanism exists to cover, straight back on screen.
  const standalone = window.navigator?.standalone === true
    || window.matchMedia?.("(display-mode: standalone)").matches === true;
  if (!standalone) return 0;
  // env() is only readable off a laid-out box — getComputedStyle hands back
  // the unresolved token stream for a custom property holding it.
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top, 0px)";
  (document.body || document.documentElement).appendChild(probe);
  const insetTop = probe.getBoundingClientRect().height;
  probe.remove();
  if (insetTop <= 0) return 0;
  const short = (window.screen?.height || 0) - window.innerHeight;
  if (short <= 0) return 0;
  // ── Require the two to AGREE, don't just take the smaller ────────
  // In the state being corrected they are the same number, and the reason is
  // structural: the height missing from the bottom IS the status bar the page
  // is now drawing under, so `short` and `insetTop` are two measurements of
  // one status bar. Math.min() accepted them disagreeing, which is what let
  // this fire where it shouldn't: an installed PWA on a cutout Android phone
  // reports a top inset for the cutout AND a large `short` (its status bar
  // plus its system navigation bar), so the min was a real number and the nav
  // got pushed off a screen whose viewport already ended at the glass.
  //
  // Requiring agreement is what makes the result trustworthy rather than
  // merely bounded: when this returns non-zero it is now the ACTUAL distance
  // from the viewport's bottom edge to the glass, so callers can seat a bar on
  // it and use their normal padding. A couple of px of tolerance because
  // insetTop comes off getBoundingClientRect and can be fractional.
  return Math.abs(short - insetTop) <= 2 ? Math.round(insetTop) : 0;
};

// ── Reading an inset from JS ──────────────────────────────────────
// The same probe measureVpBand uses, pointed at the bottom inset and
// exported, because the bottom-nav clearance needs this as a NUMBER.
//
// It used to be CSS — `max(<measured>px, calc(env(safe-area-inset-bottom) +
// 72px))` — which reads well and puts the floor exactly where it belongs. But
// a CSS function that an engine won't parse takes its whole declaration with
// it, and the failure mode of this particular declaration is content sitting
// under the bar with no scroll left to reach it. A number can't be dropped.
export const readSafeAreaBottom = () => {
  if (typeof document === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom, 0px)";
  (document.body || document.documentElement).appendChild(probe);
  const inset = probe.getBoundingClientRect().height;
  probe.remove();
  return inset > 0 ? inset : 0;
};

export const syncVpBand = () => {
  if (typeof document === "undefined") return 0;
  const band = measureVpBand();
  document.documentElement.style.setProperty("--bc-vp-band", `${band}px`);
  return band;
};

// The same figure as a NUMBER, for the nav's clearance floor, which is
// arithmetic rather than CSS. Reads back what syncVpBand wrote — that runs at
// module init before React mounts, and again on resize/orientationchange.
export const readVpBand = () => {
  if (typeof document === "undefined") return 0;
  const n = parseFloat(document.documentElement.style.getPropertyValue("--bc-vp-band"));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// ── Global stylesheet ──
// Single source of truth for the document-level CSS. Both the initial
// injection below and App's theme-toggle effect call this, so the two can
// no longer drift apart (they were duplicated string literals before).
//
// Layout contract: html/body/#root are a plain full-height, non-scrolling,
// non-overscrolling backdrop painted in the theme bg. All real layout is
// done by the app shell, which is position:fixed; inset:0 on top of them.
//
// ── html AND body carry the CARD colour, #root carries bg ─────────
// The strip below the layout viewport, on a webview that doesn't fill the
// screen (see VP_BAND above), is painted by the document's background rather
// than by any element — nothing positioned can reach it. That strip sits
// directly under the bottom nav, so the colour it wants is the nav's, not the
// page's: painting it `card` makes the bar read as reaching the glass instead
// of floating above a bare band, with no measurement and at any band height.
//
// It is on BOTH html and body on purpose. Per CSS it is the ROOT element's
// background that propagates to the canvas, so `html` alone should do it — and
// on a real device it did not. A 2020 SE with a short webview kept showing the
// strip in `bg` while html was already `card`, which says WebKit is sampling
// the BODY for the out-of-viewport paint, not the root. Setting both is robust
// to which one it actually reads, and costs nothing.
//
// #root keeps `bg`, and it covers the entire layout viewport (as does the app
// shell, which paints bg over it again), so every device is pixel-identical
// inside the viewport and the card colour is painted only where it would
// otherwise be a bare strip.
export const bcGlobalCSS = (bg, card) => `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  /* ── A visible focus ring, for the keyboard only ──
     Nothing here drew one, so tabbing through the app (a desktop browser, a
     Bluetooth keyboard, switch access) moved focus with no sign of where it
     was. :focus-visible matches keyboard focus and not a tap, so a phone
     never shows it. */
  :focus-visible { outline: 2px solid ${BC.amber}; outline-offset: 2px; }
  input:focus-visible, textarea:focus-visible, select:focus-visible { outline-offset: 0; }

  /* ── The score row's window, sliding ──
     The − and + nudges reach PAST the five numbers on screen, so a tap on
     either can move the whole window (components/ui ScoreButtonRow). It used
     to swap all five in a single frame, which does not read as a row that
     moved — it reads as a flicker, and the eye re-reads every number to work
     out what happened.

     So the controls enter from the side the window came from: nudge up, the
     window walks right, and the new numbers arrive from the right.

     Sixteen pixels over MOTION, on a gentle ease-out. The first pass was ten
     over MOTION_FAST on an ease-out-QUINT, and measured mid-flight it was 92%
     finished 60ms in — which is not an animation anybody sees, it is the same
     snap with a wind-up. Far enough and long enough to read as a row that
     moved; not so far that it is a thing you wait for between taps.

     The fade starts at a quarter rather than nothing: a control that
     materialises out of transparent reads as a NEW control, and these are the
     same five the thumb was already on.

     Defined here rather than in a <style> beside the row, because there are
     four of those rows on a scoring screen and this is one rule.

     ── And off, for anybody who asked for it ──
     The app's first motion on a control people tap eighteen times a round,
     so it is the first thing that has owed this. Scoped to the class rather
     than added globally: the toast's entrance is a different question and
     this is not the change that should answer it. */
  @keyframes bcScoreInRight { from { transform: translateX(16px); opacity: 0.25; } to { transform: none; opacity: 1; } }
  @keyframes bcScoreInLeft  { from { transform: translateX(-16px); opacity: 0.25; } to { transform: none; opacity: 1; } }
  @media (prefers-reduced-motion: reduce) {
    .bc-score-slide { animation: none !important; }
  }

  html, body {
    height: 100%;
    width: 100%;
    background: ${card};
    overflow: hidden;
    overscroll-behavior: none;
  }
  #root {
    height: 100%;
    width: 100%;
    background: ${bg};
    overflow: hidden;
    overscroll-behavior: none;
  }
  body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; }
  /* ── All-caps, app-wide ──
     One inherited rule instead of a textTransform on every style object — the
     app is styled inline, so per-component opt-in would be hundreds of edits
     and every new component a chance to forget. Form controls are named
     explicitly because a UA stylesheet is the one place that can interrupt
     inheritance on them; this is display-only, so what lands in Firestore is
     still exactly what the director typed.

     On BODY, not on #root, and that is the whole point of it. A popup opened
     with the portal prop is a direct child of <body> (components/Popup uses
     createPortal, so a transformed ancestor cannot trap it), which put it
     outside a rule anchored on #root: the app was all-caps everywhere except
     the layer that floats above it. The Full Scorecard sheet was the visible
     one — four names and a Sign Card button in sentence case over an app that
     shouts — and every other portaled surface had it too: the confirm modal,
     the Toast, the sync banner. Anything that genuinely wants its own case
     sets textTransform itself and still wins on specificity, which is what
     components/ErrorBoundary does to keep a stack trace readable. */
  body, body input, body textarea, body select, body button {
    text-transform: uppercase;
  }
  /* Form controls take a UA font unless told to inherit, so every button that
     didn't name FONT itself (the bottom nav, the More menu) drew in Arial. */
  body { font-family: ${FONT}; }
  button, input, select, textarea { font-family: inherit; }
`;

// ── Inject global styles ──
// The body bg is set on initial load so the page paints the correct theme
// before React mounts. A useEffect in App keeps it in sync when the user
// toggles the theme (the injected rules below would otherwise be stale).
// The element id is fixed so App can `getElementById` and replace
// .textContent on theme toggle.
if (typeof document !== "undefined") {
  const _style = document.createElement("style");
  _style.id = "bc-global-style";
  _style.textContent = bcGlobalCSS(BC.bg, BC.card);
  document.head.appendChild(_style);

  // ── Measure the band below the viewport (see VP_BAND above) ──
  // Measured before React mounts so the nav never paints in the wrong place,
  // and re-measured on the events that can change it. Both listeners are for
  // the lifetime of the document, so there is nothing to tear down.
  syncVpBand();
  window.addEventListener("resize", syncVpBand);
  window.addEventListener("orientationchange", syncVpBand);
}

// ══════════════════════════════════════════════════════════════════
//  R — the corner-radius scale
// ══════════════════════════════════════════════════════════════════
//
// Every radius in this app started as a loose literal at a call site, and loose
// literals are how it ended up with 242 of them across 14 distinct values —
// none of which anyone chose, all of which someone typed. A 1px step is
// invisible on its own and indistinguishable from a mistake, so nothing in
// review catches it.
//
// The rungs describe a ROLE, not a size. Reach for the one whose role matches
// what you are drawing; if none fits, add a rung HERE with a note on what it is
// for, so the next person inherits a decision instead of a digit.
//
// WBC carries the same scale under the same names with its own values — the
// vocabulary is shared, the numbers are each app's own, exactly as FS is.
export const R = {
  xs:   4,   // swatches, inline marks, the tightest grid inputs
  sm:   6,   // chips, badges, small controls
  md:   8,   // the default — controls inside a card
  lg:  10,   // cards and list rows
  xl:  12,   // panels
  modal: 14, // the modal card — its own rung because it is its own thing, and
             // snapping it to 12 or 16 would restyle every popup in the app
  xxl: 16,   // bottom sheets and the largest panels
  pill: 999, // fully-rounded tracks, tags and avatars
};

// ══════════════════════════════════════════════════════════════════
//  MOTION — transition durations
// ══════════════════════════════════════════════════════════════════
//
// Three speeds, because the app was carrying seven spellings of about four.
// `transition: `opacity ${MOTION}`` rather than a literal, so a change of pace
// is one edit rather than a search.
export const MOTION_FAST = "0.15s"; // a control acknowledging a tap
export const MOTION = "0.2s";       // the default — hovers, fades, small moves
export const MOTION_SLOW = "0.4s";  // something entering or leaving the screen
