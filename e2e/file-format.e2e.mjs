// 글을 열기만 해서는 파일이 바뀌지 않고, 고쳐도 줄바꿈(CRLF)·BOM·frontmatter 모양을 지키는지 실제 앱에서 확인한다.
// 먼저 `pnpm build`가 필요하다.
import fs from "node:fs";
import path from "node:path";

import { createReporter, DOC_END, launchApp, sleep } from "./helpers.mjs";

const { assert } = createReporter();
const CASES = {
  크알엘에프: "# 큰 제목\r\n\r\n가나다\r\n\r\n- 하나\r\n- 둘\r\n\r\n끝 문단\r\n",
  비오엠: "\uFEFF---\na: 1\n---\n\n끝 문단\n",
  붙은속성: "---\na: 1\n---\n끝 문단\n",
  끝줄없음: "가나다\n\n끝 문단",
  빈줄많음: "가나다\n\n끝 문단\n\n\n\n",
};
const files = Object.fromEntries(Object.entries(CASES).map(([name, text]) => [`${name}.md`, text]));
const env = await launchApp({ open: Object.keys(CASES)[0], files });
const { app, page, ws } = env;
const read = (name) => fs.readFileSync(path.join(ws, `${name}.md`), "utf8");
const open = async (name) => {
  await page.locator("aside").first().getByRole("button", { name, exact: true }).first().click();
  await page.locator(".note-prose", { hasText: "끝 문단" }).waitFor();
};

for (const name of Object.keys(CASES)) {
  await open(name);
  // 자동 저장(0.6초)이 돌 시간을 넉넉히 준다.
  await sleep(1100);
  assert(read(name) === CASES[name], `${name}: 열기만 하면 파일이 그대로다 ${JSON.stringify(read(name))}`);
}

for (const [name, expected] of [
  ["크알엘에프", CASES.크알엘에프.replace("끝 문단", "끝 문단!")],
  ["비오엠", CASES.비오엠.replace("끝 문단", "끝 문단!")],
  ["붙은속성", CASES.붙은속성.replace("끝 문단", "끝 문단!")],
]) {
  await open(name);
  await page.locator(".note-prose p", { hasText: "끝 문단" }).click();
  await page.keyboard.press(DOC_END);
  await page.keyboard.type("!");
  await sleep(1200);
  assert(read(name) === expected, `${name}: 고쳐도 파일 모양을 지킨다 ${JSON.stringify(read(name))}`);
}

// 연 직후 다른 프로그램이 고치면 충돌이 아니라 새 내용을 불러온다.
await open("끝줄없음");
await open("빈줄많음");
fs.writeFileSync(path.join(ws, "빈줄많음.md"), "밖에서 고침\n");
await page.locator(".note-prose", { hasText: "밖에서 고침" }).waitFor({ timeout: 5000 }).catch(() => {});
assert((await page.locator(".note-prose").innerText()).includes("밖에서 고침"), "연 직후의 바깥 변경을 바로 불러온다");
assert((await page.getByRole("alert").count()) === 0, "고친 것이 없으면 충돌을 묻지 않는다");

await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
