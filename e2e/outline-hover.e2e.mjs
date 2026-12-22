// 떠 있는 목차 카드에 실제 마우스를 올리면 전체 목차가 펼쳐지고, 고정 버튼을 눌러 펼친 채로 둘 수 있는지 확인한다.
// 글 칸이 카드를 덮어 마우스를 가로채는 문제는 focus()로는 드러나지 않으므로 반드시 마우스 좌표로 시험한다.
// 먼저 `pnpm build`가 필요하다. 리눅스에서는 `xvfb-run -a pnpm test:e2e:outline-hover`
import path from "node:path";

import { createReporter, launchApp, OUT, sleep } from "./helpers.mjs";

const { assert } = createReporter();
const body = Array.from({ length: 4 }, (_, i) => `${i + 1}번째 문단입니다. 목차 카드 아래로 글이 지나갑니다.`).join("\n\n");
const env = await launchApp({
  open: "회고",
  files: { "회고.md": `# 1. 4달 동안 한 일, 한눈에 보기\n\n${body}\n\n## 잘한 일\n\n${body}\n\n# 2. 다음 할 일\n\n${body}\n` },
});
const { page, logs } = env;
const outline = page.getByRole("navigation", { name: "목차" });
const pin = outline.locator("button[aria-pressed]");
const full = outline.getByRole("button", { name: "2. 다음 할 일" });

const leave = async () => {
  await page.mouse.move(700, 700);
  await sleep(350);
};
/** 카드 안을 3px 간격으로 짚어, 카드 대신 마우스를 받는 요소들을 모은다 (12px짜리 너비 손잡이도 놓치지 않게) */
const covering = () =>
  outline.evaluate((nav) => {
    const r = nav.getBoundingClientRect();
    const found = new Set();
    // 둥근 모서리 밖은 카드가 아니므로 8px 안쪽만 본다.
    for (let x = r.left + 8; x < r.right - 8; x += 3) {
      for (let y = r.top + 8; y < r.bottom - 8; y += 3) {
        const hit = document.elementFromPoint(x, y);
        if (!nav.contains(hit)) found.add(hit?.getAttribute("aria-label") ?? hit?.className ?? "없음");
      }
    }
    return [...found].join(" / ");
  });

// 한 줄 카드(1280)와 글 옆 여백의 카드(2000), 그리고 글 너비 손잡이가 접힌 카드 가운데(1550)나 고정 버튼(1825) 위로 지나가는 너비.
for (const [label, width, compact] of [["좁은 창", 1280, true], ["손잡이가 카드와 겹치는 창", 1550], ["손잡이가 고정 버튼과 겹치는 창", 1825], ["넓은 창", 2000, false]]) {
  await page.setViewportSize({ width, height: 820 });
  await leave();
  if (compact !== undefined) assert(((await outline.getAttribute("data-compact")) === "true") === compact, `${label}: 카드 모양이 창 너비에 맞는다`);
  assert(!(await full.isVisible()), `${label}: 처음에는 접혀 있다`);
  const overClosed = await covering();
  assert(overClosed === "", `${label}: 접힌 카드를 덮는 것이 없다 ${overClosed}`);

  const card = await outline.boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2, { steps: 5 });
  await sleep(350);
  await page.screenshot({ path: path.join(OUT, `outline-hover-${width}.png`) });
  const opened = (await full.isVisible()) && (await pin.isVisible());
  assert(opened, `${label}: 마우스를 올리면 전체 목차와 고정 버튼이 보인다`);
  if (!opened) continue;
  const overOpened = await covering();
  assert(overOpened === "", `${label}: 펼친 카드를 덮는 것이 없다 ${overOpened}`);

  // 카드 안에서 마우스를 옮겨 고정 버튼까지 간다.
  const button = await pin.boundingBox();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2, { steps: 8 });
  await page.mouse.down();
  await page.mouse.up();
  await page.evaluate(() => document.activeElement?.blur());
  await leave();
  await page.screenshot({ path: path.join(OUT, `outline-pinned-${width}.png`) });
  const stays = (await outline.getAttribute("data-pinned")) === "true" && (await full.isVisible());
  assert(stays, `${label}: 고정하면 마우스를 치워도 펼쳐져 있다`);
  if (!stays) continue;

  await pin.click();
  await page.evaluate(() => document.activeElement?.blur());
  await leave();
  assert((await outline.getAttribute("data-pinned")) === null && !(await full.isVisible()), `${label}: 고정을 풀고 마우스를 치우면 접힌다`);
}

assert(logs.length === 0, `콘솔 오류/경고 없음 ${logs.join(" | ")}`);
await env.close();
