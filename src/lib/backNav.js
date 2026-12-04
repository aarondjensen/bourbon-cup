// ══════════════════════════════════════════════════════════════════
//  backNav — what the Back button does.
// ══════════════════════════════════════════════════════════════════
//
// The app's tabs are one piece of React state, not routes, so nothing gave the
// system Back button anything to pop: on Android it quit the app from any
// tab or sheet, and in a browser it left the site. Back should peel one layer
// — the top sheet, then the menu, then a tab back to the board — and only
// then do what it did before.
//
// Pure decision here, so it is tested; App wires it to the Capacitor
// `backButton` event and to `popstate`.

// Popups register while mounted; the last one registered is the one on top.
const popups = [];
export function registerPopup(close) {
  popups.push(close);
  return () => {
    const i = popups.lastIndexOf(close);
    if (i >= 0) popups.splice(i, 1);
  };
}
export const closeTopPopup = () => {
  const close = popups[popups.length - 1];
  if (!close) return false;
  close();
  return true;
};
export const popupOpen = () => popups.length > 0;

// → "popup" | "menu" | "home" | "exit"
export function backAction({ popup = false, menuOpen = false, view = "leaderboard", boardOnly = false } = {}) {
  if (popup) return "popup";
  if (menuOpen) return "menu";
  if (!boardOnly && view !== "leaderboard") return "home";
  return "exit";
}
