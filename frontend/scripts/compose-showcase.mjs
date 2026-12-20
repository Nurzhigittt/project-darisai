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
const logo = (dark) => fs.readFileSync(path.join(root,"brand/logo/daris-logo-"+(dark?"dark":"light")+".svg")).toString("base64");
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
  section{position:absolute;overflow:hidden;outline:1px solid #18363c26;box-shadow:0 10px 24px #0d303612}
  section img{width:100%;position:absolute} .logo{height:64px}</style><header><img class="logo" alt="DärisAI" src="data:image/svg+xml;base64,${logo(dark)}">${label}</header>${screens.join("")}`);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:path.join(out,name+".png")});
}
const live="professor-live", signal="student-mobile";
// Crops are in final CSS pixels. Keep source aspect ratios and avoid partial controls.
for (const dark of [false,true]) {
  await spread(dark?"hero-dark":"hero","Signal & Ripple",[[live,72,138,1248,934],["student-ready",1354,138,374,920]],dark);
  await spread(dark?"social-dark":"social","Signal & Ripple",[[live,50,98,926,492,210],[signal,1012,98,218,492]],dark,1280,640);
}
await spread("ripple","Ripple",[[live,82,122,1636,1113,97]],false,1800,1300);
await spread("signal","Signal",[["student-ready",76,125,388,937],[signal,526,125,388,937],["student-ended-mobile",976,125,388,879]],true,1440,1120);
await spread("replay","Replay",[["replay-evidence",80,129,1440,917]],false,1600,1110);
await spread("axiom","Axiom",[["replay-dialogue",65,112,1570,708]],true,1700,884);
await spread("review","GapCards & BriefNext",[["gapcards-evidence",56,132,828,883],["brief",916,132,828,838]],false,1800,1080);
await spread("analytics","Итоги лекции и динамика курса",[["summary",55,128,827,902],["cohort",918,128,827,774]],false,1800,1090);
await spread("privacy","Конфиденциальность",[["privacy",65,130,1075,1115],["join-mobile",1180,130,455,1115]],false,1700,1305);
await spread("responsive","На компьютере и телефоне",[["landing-dark",62,138,1280,594],["landing-mobile",1382,138,356,594]],true,1800,792);
fs.copyFileSync(path.join(out,"social.png"),path.join(root,"frontend/public/social-preview.png"));
for (const variant of ["light","dark"]) {
  const file = variant === "light" ? "social.png" : "social-dark.png";
  fs.copyFileSync(path.join(out,file),path.join(root,"brand/social/social-preview-"+variant+".png"));
}
await browser.close();
