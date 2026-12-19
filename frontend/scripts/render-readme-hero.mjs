// Render the light and dark README hero banners from the current gallery captures.
// Run from frontend/: node scripts/render-readme-hero.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const brand = path.join(root, "brand");
const readme = path.join(brand, "readme");
const outHtml = path.join(readme, ".hero-render.html");
const heroLight = path.join(readme, "hero-light.png");
const heroDark = path.join(readme, "hero-dark.png");

function html(theme) {
  const dark = theme === "dark";
  const vars = dark
    ? {
        bg0: "#0D2229",
        bg1: "#122C34",
        bg2: "#1B3842",
        ink: "#EAF2EF",
        muted: "#B0CBC2",
        accent: "#FF70A6",
        accent2: "#FFB3D0",
        line: "rgba(234,242,239,.14)",
        pill: "rgba(234,242,239,.08)",
        chip: "rgba(234,242,239,.09)",
        tile: "#EAF2EF",
        glow: "rgba(255,112,166,.18)",
        glow2: "rgba(46,88,134,.24)",
        logoInk: "#EAF2EF",
      }
    : {
        bg0: "#F7FBF9",
        bg1: "#EAF2EF",
        bg2: "#F8E9EF",
        ink: "#122C34",
        muted: "#4E6870",
        accent: "#912F56",
        accent2: "#B44B74",
        line: "rgba(18,44,52,.12)",
        pill: "rgba(255,255,255,.62)",
        chip: "rgba(255,255,255,.66)",
        tile: "#EAF2EF",
        glow: "rgba(255,112,166,.24)",
        glow2: "rgba(34,72,112,.10)",
        logoInk: "#122C34",
      };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><base href="${pathToFileURL(readme).href}/">
<style>
@font-face{font-family:Geo;src:url("../fonts/geologica.woff2") format("woff2");font-weight:100 900;font-display:block}
@font-face{font-family:Plex;src:url("../fonts/plex.woff2") format("woff2");font-weight:400;font-display:block}
@font-face{font-family:Plex;src:url("../fonts/plex-medium.woff2") format("woff2");font-weight:500;font-display:block}
*{box-sizing:border-box}html,body{margin:0;width:1600px;height:900px;overflow:hidden}
body{font-family:Plex,Arial,sans-serif;color:${vars.ink};background:${vars.bg1}}
.hero{position:relative;width:1600px;height:900px;overflow:hidden;background:
  radial-gradient(ellipse 780px 560px at 88% 22%,${vars.glow},transparent 68%),
  radial-gradient(ellipse 620px 480px at 6% 100%,${vars.glow2},transparent 72%),
  linear-gradient(126deg,${vars.bg0} 0%,${vars.bg1} 45%,${vars.bg2} 100%)}
.hero:before{content:"";position:absolute;inset:0;background-image:radial-gradient(circle,${vars.ink} 1.2px,transparent 1.5px);background-size:26px 26px;opacity:.09;mask-image:linear-gradient(120deg,#000 0%,transparent 58%)}
.hero:after{content:"";position:absolute;right:-190px;top:-205px;width:790px;height:790px;border-radius:50%;border:1px solid ${vars.line};box-shadow:0 0 0 62px transparent,0 0 0 63px ${vars.line},0 0 0 148px transparent,0 0 0 149px ${vars.line};opacity:.72}
.top{position:absolute;left:74px;right:70px;top:50px;display:flex;justify-content:space-between;align-items:center;z-index:3}
.brand{display:flex;align-items:center;gap:13px}
.mark{width:45px;height:45px;border-radius:13px;background:${vars.tile};display:grid;place-items:center;box-shadow:0 3px 10px rgba(18,44,52,.08)}
.mark img{width:31px;height:31px}
.wordmark{font-family:Geo,sans-serif;font-size:27px;font-weight:600;letter-spacing:-.045em;color:${vars.ink}}
.top-pill{font-family:Geo,sans-serif;font-size:11px;letter-spacing:.17em;font-weight:600;padding:10px 16px;border:1px solid ${vars.line};border-radius:999px;color:${vars.accent};background:${vars.pill}}
.copy{position:absolute;left:75px;top:166px;width:770px;z-index:4}
.eyebrow{font-family:Geo,sans-serif;color:${vars.accent};font-size:13px;font-weight:650;letter-spacing:.16em;line-height:1.4}
h1{font-family:Geo,sans-serif;font-weight:600;letter-spacing:-.055em;font-size:102px;line-height:.93;margin:21px 0 27px;color:${vars.ink}}
h1 span{color:${vars.accent};display:inline-block}
.lede{font-size:23px;line-height:1.45;color:${vars.muted};max-width:690px;margin:0;letter-spacing:-.01em}
.chips{display:flex;flex-wrap:wrap;gap:9px;margin-top:30px}
.chip{font-size:13px;color:${vars.ink};padding:8px 13px;border-radius:999px;border:1px solid ${vars.line};background:${vars.chip}}
.foot{position:absolute;left:75px;right:72px;bottom:42px;display:flex;justify-content:space-between;align-items:center;font-size:12px;color:${vars.muted};z-index:4}
.foot b{font-weight:500;color:${vars.ink}}
.stage{position:absolute;right:42px;top:134px;width:790px;height:710px;z-index:2}
.stage .wash{position:absolute;right:15px;top:72px;width:650px;height:560px;border-radius:48% 52% 44% 56%;background:linear-gradient(135deg,${vars.glow},transparent 76%);transform:rotate(-14deg)}
.desktop{position:absolute;right:15px;top:10px;width:748px;filter:drop-shadow(0 34px 42px rgba(18,44,52,.18));transform:rotate(1.2deg)}
.desktop img{display:block;width:100%;height:auto}
.mobile{position:absolute;right:-6px;top:230px;width:225px;filter:drop-shadow(0 26px 28px rgba(18,44,52,.22));transform:rotate(3.5deg)}
.mobile img{display:block;width:100%;height:auto}
.note{position:absolute;right:32px;top:112px;font-family:Geo,sans-serif;font-size:11px;letter-spacing:.13em;text-transform:uppercase;color:${vars.accent};padding:8px 12px;border-radius:8px;background:${vars.pill};border:1px solid ${vars.line}}
.spark{position:absolute;left:770px;top:113px;width:32px;height:32px;opacity:.8}
.spark:before,.spark:after{content:"";position:absolute;background:${vars.accent};border-radius:2px}
.spark:before{left:15px;top:0;width:2px;height:32px}.spark:after{left:0;top:15px;width:32px;height:2px}
</style></head><body><div class="hero">
  <div class="top"><div class="brand"><div class="mark"><img src="../logo/daris-mark.svg"></div><div class="wordmark">DärisAI</div></div><div class="top-pill">CLASSROOM INTELLIGENCE · OPEN SOURCE</div></div>
  <div class="spark"></div>
  <div class="stage"><div class="wash"></div><div class="note">Signal → Ripple → Clarity</div><div class="desktop"><img src="gallery/professor-live.png" alt=""></div><div class="mobile"><img src="gallery/student-mobile.png" alt=""></div></div>
  <div class="copy">
    <div class="eyebrow">DIDN’T UNDERSTAND EVERYTHING? THAT’S OKAY.</div>
    <h1>Make<br>understanding<br><span>visible.</span></h1>
    <p class="lede">A calm classroom signal layer for the moment a lecture loses the room — without student accounts, microphones, or individual records.</p>
    <div class="chips"><span class="chip">Signal → Ripple</span><span class="chip">Evidence-linked Replay</span><span class="chip">Teacher-approved AI</span></div>
  </div>
  <div class="foot"><span><b>Local-first intelligence.</b> Human-centered education.</span><span>No student accounts · Open source · MIT</span></div>
</div></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
for (const theme of ["light", "dark"]) {
  fs.writeFileSync(outHtml, html(theme), "utf8");
  await page.goto(pathToFileURL(outHtml).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: theme === "light" ? heroLight : heroDark, type: "png" });
  console.log("rendered hero", theme);
}
await browser.close();
fs.unlinkSync(outHtml);
