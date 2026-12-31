// ══════════════════════════════════════════════════════════════════
//  smoke — does the BUILT app open at all?
// ══════════════════════════════════════════════════════════════════
//
// Unit tests mount components under jsdom; none of them runs the production
// bundle in a browser, which is where a missing import, a bad chunk split or a
// crash in App's own body shows up (the "black screen" failure). This serves
// dist/ and drives it with headless Chromium.
//
// THE NETWORK IS BLOCKED: every request that is not the local server is
// aborted. AdminView auto-saves, and this must never be able to reach the live
// tournament — so it also checks that no request was even attempted against
// Firestore's write endpoint.
//
//   npm run build && node scripts/smoke.mjs
//
// Needs `playwright` (preinstalled in the cloud sandbox; in CI, `npm i
// --no-save playwright && npx playwright install --with-deps chromium`).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const PORT = 4173 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], { stdio: "ignore" });
const stop = () => { try { server.kill(); } catch { /* gone */ } };
process.on("exit", stop);

const failures = [];
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); if (!ok) failures.push(name); };

for (let i = 0; i < 60; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 250));
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const pageErrors = [];
  const attempted = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(BASE)) return route.continue();
    attempted.push(url);
    return route.abort();
  });

  await page.goto(BASE, { waitUntil: "load" });
  await page.getByText("View the leaderboard", { exact: false }).first().waitFor({ timeout: 15000 });
  check("sign-in screen renders", true);

  await page.getByText("View the leaderboard", { exact: false }).first().click();
  await page.getByRole("button", { name: "Sign in" }).waitFor({ timeout: 15000 });
  check("board-only door opens the leaderboard", true);
  check("no bottom nav in board-only mode", (await page.getByRole("button", { name: "Scoring" }).count()) === 0);

  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("View the leaderboard", { exact: false }).first().waitFor({ timeout: 15000 });
  check("Sign in returns to the sign-in screen", true);

  check("no uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
  const writes = attempted.filter((u) => /firestore\.googleapis\.com.*(Write|commit)/i.test(u));
  check("nothing tried to write to Firestore", writes.length === 0);
} catch (e) {
  check("smoke run", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  stop();
}
process.exit(failures.length ? 1 : 0);
