// Takes one screenshot per page in light mode and in dark mode.
// Use it before a deploy to see the pages you changed.
//
//   npm run dev                (in another terminal)
//   node scripts/screenshots.mjs
//
// Set BASE_URL to point at the live site, for example
//   BASE_URL=https://skillbridgeaicareerready01.vercel.app node scripts/screenshots.mjs
//
// Pages behind the login are skipped. Add their paths to PAGES after you log in
// inside the same browser profile with HEADLESS=0.

import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const OUT_DIR = process.env.OUT_DIR ?? "screenshots";
const HEADLESS = process.env.HEADLESS !== "0";
const PAGES = ["/", "/auth"];

const THEMES = ["light", "dark"];

await mkdir(OUT_DIR, { recursive: true });

// The bundled headless shell can fail on some Windows machines, so try the
// installed Chrome first and fall back to the bundled browser.
async function launch() {
  const channel = process.env.BROWSER_CHANNEL ?? "chrome";
  try {
    return await chromium.launch({ headless: HEADLESS, channel });
  } catch {
    return chromium.launch({ headless: HEADLESS });
  }
}

const browser = await launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();

  for (const theme of THEMES) {
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate((value) => {
      window.localStorage.setItem("skillbridge:theme", value);
    }, theme);

    for (const path of PAGES) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
      const name = `${theme}${path.replaceAll("/", "-") || "-home"}.png`;
      await page.screenshot({ path: `${OUT_DIR}/${name}`, fullPage: true });
      console.log(`saved ${OUT_DIR}/${name}`);
    }
  }
} finally {
  await browser.close();
}
