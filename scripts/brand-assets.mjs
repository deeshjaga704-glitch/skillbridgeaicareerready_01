// Renders the app icons and the social share image from the brand colours.
// Run with: node scripts/brand-assets.mjs
import { chromium } from "playwright";

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="100%" height="100%">
  <rect width="64" height="64" rx="16" fill="#D4193C" />
  <g fill="#FFFFFF">
    <path d="M26 13 Q31.5 28.5 46 34 Q31.5 39.5 26 54 Q20.5 39.5 6 34 Q20.5 28.5 26 13Z" />
    <path d="M48 8 Q50.2 13.8 56 16 Q50.2 18.2 48 24 Q45.8 18.2 40 16 Q45.8 13.8 48 8Z" opacity=".9" />
    <path d="M49 37.5 Q50.8 42.2 55.5 44 Q50.8 45.8 49 50.5 Q47.2 45.8 42.5 44 Q47.2 42.2 49 37.5Z" opacity=".8" />
  </g>
</svg>`;

const browser = await chromium.launch({ channel: "chrome" });

async function renderIcon(size, path) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<body style="margin:0;width:${size}px;height:${size}px">${ICON_SVG.replace('width="100%"', `width="${size}"`).replace('height="100%"', `height="${size}"`)}</body>`,
  );
  await page.screenshot({ path, omitBackground: true });
  await page.close();
}

await renderIcon(192, "public/icon-192.png");
await renderIcon(512, "public/icon-512.png");

const ogPage = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await ogPage.setContent(`<!doctype html>
<html>
  <body style="margin:0;width:1200px;height:630px;background:#d4193c;font-family:'Instrument Sans',Segoe UI,Helvetica,Arial,sans-serif;color:#14171a;display:flex;align-items:center;justify-content:center">
    <div style="width:1000px;background:#fafaf7;border-radius:36px;padding:64px 72px;box-sizing:border-box">
      <div style="display:flex;align-items:center;gap:20px">
        <div style="width:72px;height:72px">${ICON_SVG.replace('width="100%"', 'width="72"').replace('height="100%"', 'height="72"')}</div>
        <div style="font-size:30px;font-weight:700;letter-spacing:-.02em">SkillBridge AI</div>
      </div>
      <div style="margin-top:48px;font-family:'Instrument Serif',Georgia,serif;font-size:72px;line-height:1.05;letter-spacing:-.02em">
        Verified skills.<br />Readiness you can prove.
      </div>
      <div style="margin-top:36px;font-size:26px;color:#5b6064">
        Evidence-backed readiness for students, trusted by employers.
      </div>
      <div style="margin-top:44px;display:inline-block;background:#d4193c;color:#fff;font-size:22px;font-weight:600;padding:14px 28px;border-radius:999px">
        skillbridgeaicareerready01.vercel.app
      </div>
    </div>
  </body>
</html>`);
await ogPage.screenshot({ path: "public/og-image.png" });
await ogPage.close();

await browser.close();
console.log("Wrote public/icon-192.png, public/icon-512.png and public/og-image.png");
