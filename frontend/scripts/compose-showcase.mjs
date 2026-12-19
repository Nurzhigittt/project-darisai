import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = process.env.README_SHOT_DIR ?? path.join(root,"brand/readme/raw");
const out = path.join(root,"brand/readme/showcase");
fs.mkdirSync(out,{recursive:true});
const asset = (file) => fs.readFileSync(file).toString("base64");
const font = asset(path.join(root,"brand/fonts/geologica.woff2"));
const browser = await chromium.launch();
const page = await browser.newPage();
async function spread(name, label, shots, dark=false, width=1800, height=1140) {
  await page.setViewportSize({width,height});
  const screens = shots.map(([id,x,y,w,h,top=0]) => {
    const data=asset(path.join(source,id+".png"));
    return `<section style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${w<500?32:14}px"><img style="top:-${top}px" src="data:image/png;base64,${data}"></section>`;
  });
  await page.setContent(`<style>
  @font-face{font-family:G;src:url(data:font/woff2;base64,${font})}
  body{background:${dark?"#122f37":"#e6f1ed"};color:${dark?"#f5f6f4":"#112e35"};font:500 35px G;letter-spacing:-1px}
  header{position:absolute;left:4%;right:4%;top:4%;display:flex;justify-content:space-between;align-items:center}
  b{font-weight:720;letter-spacing:-2px} section{position:absolute;overflow:hidden;outline:1px solid #18363c26;box-shadow:0 10px 24px #0d303612}
  img{width:100%;position:absolute}</style><header><b>DärisAI</b>${label}</header>${screens.join("")}`);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:path.join(out,name+".png")});
}
const live="professor-live", signal="student-mobile";
for (const dark of [false,true]) {
  await spread(dark?"hero-dark":"hero","Signal & Ripple",[[live,72,134,1248,910],[signal,1350,175,378,818]],dark);
  await spread(dark?"social-dark":"social","Signal & Ripple",[[live,50,94,902,499,112],[signal,1004,94,230,497]],dark,1280,640);
}
await spread("ripple","Ripple",[[live,105,125,1590,962,105]]);
await spread("signal","Signal",[[signal,447,129,432,934],["student-ended-mobile",921,129,432,934]],true);
await spread("replay","Replay",[["replay-evidence",130,125,1540,904,95]]);
await spread("axiom","Axiom",[["discussion",130,123,1540,973,959]],true);
await spread("review","GapCards & BriefNext",[["gapcards-evidence",60,134,825,505,245],["brief",915,134,825,505,93]],false,1800,700);
await spread("analytics","Lecture summary & cohort memory",[["summary",60,130,825,598],["cohort",915,130,825,598]],false,1800,800);
await spread("privacy","Student privacy",[["privacy",72,134,1248,910],[signal,1350,175,378,818]]);
await spread("responsive","Desktop & mobile",[["landing-dark",72,151,1248,865],["landing-mobile",1350,175,378,818]],true);
fs.copyFileSync(path.join(out,"social.png"),path.join(root,"frontend/public/social-preview.png"));
for (const variant of ["light","dark"]) {
  const file = variant === "light" ? "social.png" : "social-dark.png";
  fs.copyFileSync(path.join(out,file),path.join(root,"brand/social/social-preview-"+variant+".png"));
}
await browser.close();
