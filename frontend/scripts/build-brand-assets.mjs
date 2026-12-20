// Derive every logo and icon file from the two supplied SVGs in brand/source/.
// Run from frontend/: node scripts/build-brand-assets.mjs
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").trim();
const write = (file, data) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), data);
};

const BERRY = "#912F56";
const MINT = "#EAF2EF";
const lockup = read("brand/source/logo.svg");
const symbol = read("brand/source/symbol.svg");

// Dark surfaces: only the flat fills turn mint; the gradient core keeps its colours.
const inverse = (svg) => svg.replaceAll(`fill="${BERRY}"`, `fill="${MINT}"`);
const reframe = (svg, box) => {
  const [, , w, h] = box.split(" ");
  return svg.replace(/width="[\d.]+" height="[\d.]+" viewBox="[^"]+"/, `width="${w}" height="${h}" viewBox="${box}"`);
};
// The symbol without its 256px canvas padding, for places that size it by the artwork.
const mark = reframe(symbol, "33 30.5 195 195");
// The lettering alone.
const wordmark = reframe(lockup, "168 20 456 143").replace(/<defs>.*<\/defs>/, "").replace(/<g transform="translate\(0 5\.12\).*?<\/g><circle[^>]*\/><\/g>/, "");

for (const [file, svg] of [
  ["frontend/public/brand/logo.svg", lockup],
  ["frontend/public/brand/logo-dark.svg", inverse(lockup)],
  ["frontend/public/brand/mark.svg", mark],
  ["frontend/public/brand/mark-dark.svg", inverse(mark)],
  ["brand/logo/daris-mark.svg", mark],
  ["brand/logo/daris-logo-light.svg", lockup.replace("<defs>", `<rect x="7" y="20" width="617" height="143" rx="18" fill="${MINT}"/><defs>`)],
  ["brand/logo/daris-logo-dark.svg", inverse(lockup)],
  ["brand/logo/daris-wordmark.svg", wordmark],
  ["brand/logo/daris-wordmark-inverse.svg", inverse(wordmark)],
]) write(file, svg + "\n");

const browser = await chromium.launch();
const page = await browser.newPage();

/** PNG of `svg` centred on a square: `art` is its share of the side, `radius` rounds the tile. */
async function png(svg, size, { art = 1, background = MINT, radius = 0 } = {}) {
  await page.setViewportSize({ width: size, height: size });
  const data = Buffer.from(svg).toString("base64");
  await page.setContent(`<style>html,body{margin:0;background:transparent}
    div{width:${size}px;height:${size}px;display:grid;place-items:center;background:${background};border-radius:${radius * size}px}
    img{width:${art * size}px;height:${art * size}px}</style><div><img src="data:image/svg+xml;base64,${data}"></div>`);
  await page.locator("img").evaluate((img) => img.decode());
  return page.screenshot({ omitBackground: true });
}

/** An .ico holding PNG images. */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(([size, data], index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size % 256, at);
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(([, data]) => data)]);
}

const favicon = (size) => png(mark, size, { art: 0.9, radius: 0.22 });
const favicons = [];
for (const size of [16, 32, 48]) favicons.push([size, await favicon(size)]);
write("frontend/src/app/favicon.ico", ico(favicons));
write("brand/icons/favicon.ico", ico(favicons));
write("brand/icons/favicon-32.png", favicons[1][1]);
write("brand/icons/favicon-48.png", favicons[2][1]);
write("frontend/src/app/icon.png", await favicon(64));

// Full-bleed squares: the platform applies its own mask. The maskable art is shrunk
// so the tips of both arcs stay inside the central 80% safe circle.
for (const [files, size, art] of [
  [["frontend/public/icons/daris-192.png", "brand/icons/daris-icon-192.png"], 192, 1],
  [["frontend/public/icons/daris-512.png", "brand/icons/daris-icon-512.png"], 512, 1],
  [["brand/icons/daris-icon-1024.png"], 1024, 1],
  [["frontend/public/icons/daris-apple-touch.png", "brand/icons/daris-apple-touch-180.png"], 180, 1],
  [["frontend/public/icons/daris-maskable-512.png", "brand/icons/daris-maskable-512.png"], 512, 0.8],
]) {
  const data = await png(symbol, size, { art });
  for (const file of files) write(file, data);
}
write("brand/logo/daris-mark.png", await png(mark, 1024, { background: "transparent" }));
await browser.close();
console.log("brand assets written");
