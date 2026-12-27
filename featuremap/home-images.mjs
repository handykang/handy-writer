// 지도용 화면(shots)에서 홈에 쓸 부분을 잘라 site/public/images 에 저장한다.
//   node featuremap/home-images.mjs
import fs from "node:fs";
import path from "node:path";

import { chromium } from "playwright-core";

const SHOTS = path.join(import.meta.dirname, "shots");
const OUT = path.resolve(import.meta.dirname, "../site/public/images");
const SHOT_SCALE = 1.5;
const QUALITY = 0.86;

/** [저장할 이름, 화면, 자를 곳(앱 화면 기준 px), 저장할 폭] */
const IMAGES = [
  ["write", "write", [0, 0, 1280, 820], 1920],
  ["write-960", "write", [0, 0, 1280, 820], 960],
  ["spell", "spell", [960, 0, 320, 400]],
  ["blocks", "blocks", [270, 80, 400, 500]],
  ["history", "history", [255, 74, 440, 550]],
  ["manuscript", "manuscript", [360, 58, 560, 404]],
  ["export", "export", [202, 58, 876, 634]],
  ["links", "write", [960, 0, 320, 400]],
  ["graph", "graph", [590, 160, 440, 550]],
  ["git", "git", [960, 0, 320, 400]],
  ["focus", "focus", [297, 230, 740, 536]],
  ["lamp", "lamp", [297, 270, 740, 536]],
  ["ai", "ai", [960, 0, 320, 400]],
  ["draft", "draft", [310, 56, 660, 490]],
  ...["welcome", "write", "spell", "history", "export"].map((name) => [`map-${name}`, name, [0, 0, 1280, 820], 560]),
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, shot, [x, y, width, height], outWidth = Math.round(width * SHOT_SCALE)] of IMAGES) {
  const base64 = await page.evaluate(
    async ({ source, crop, outWidth, quality }) => {
      const blob = await (await fetch(`data:image/webp;base64,${source}`)).blob();
      const bitmap = await createImageBitmap(blob, ...crop);
      const canvas = document.createElement("canvas");
      canvas.width = outWidth;
      canvas.height = Math.round((outWidth * bitmap.height) / bitmap.width);
      const drawing = canvas.getContext("2d");
      drawing.imageSmoothingQuality = "high";
      drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/webp", quality).split(",")[1];
    },
    {
      source: fs.readFileSync(path.join(SHOTS, `${shot}.webp`), "base64"),
      crop: [x, y, width, height].map((value) => Math.round(value * SHOT_SCALE)),
      outWidth,
      quality: QUALITY,
    },
  );
  fs.writeFileSync(path.join(OUT, `${name}.webp`), Buffer.from(base64, "base64"));
}
await browser.close();
console.log(`${IMAGES.length}장 저장: ${path.relative(process.cwd(), OUT)}`);
