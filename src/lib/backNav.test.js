import { describe, it, expect } from "vitest";
import { backAction, registerPopup, closeTopPopup, popupOpen } from "./backNav";

describe("backAction", () => {
  it("peels the top layer first", () => {
    expect(backAction({ popup: true, menuOpen: true, view: "scoring" })).toBe("popup");
    expect(backAction({ menuOpen: true, view: "scoring" })).toBe("menu");
    expect(backAction({ view: "scoring" })).toBe("home");
  });
  it("exits from the board, and from board-only mode wherever it is", () => {
    expect(backAction({ view: "leaderboard" })).toBe("exit");
    expect(backAction({ view: "scoring", boardOnly: true })).toBe("exit");
  });
});

describe("popup registry", () => {
  it("closes the most recently opened first and forgets unmounted ones", () => {
    const calls = [];
    const off1 = registerPopup(() => calls.push("a"));
    const off2 = registerPopup(() => calls.push("b"));
    expect(popupOpen()).toBe(true);
    closeTopPopup();
    off2();
    closeTopPopup();
    off1();
    expect(calls).toEqual(["b", "a"]);
    expect(popupOpen()).toBe(false);
    expect(closeTopPopup()).toBe(false);
  });
});
