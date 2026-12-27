// 우측 눈금 미니맵(ScrollPeek)과 호버 미리보기·검색 팝오버, 좌상단 OutlinePanel 동기화,
// 헤딩 없는 문서 폴백, FindBar/분할 화면/타자기 조명 모드 비간섭을 실제 앱에서 확인한다.
// 먼저 `pnpm build`가 필요하다. 리눅스에서는 `xvfb-run -a pnpm test:e2e:scroll-peek`
import path from "node:path";

import { createReporter, launchApp, MOD, OUT, sleep } from "./helpers.mjs";

const { assert } = createReporter();

const longDoc = [
  "# 1. 아키텍처 개요",
  "",
  "이 문서는 에디터와 미니맵의 동작을 한눈에 살피기 위한 긴 글입니다. 첫째 섹션의 핵심 요약을 담습니다.",
  "",
  "## 1-1. 렌더링 파이프라인",
  "",
  "TipTap과 ProseMirror가 마크다운 블록을 DOM으로 렌더링하는 과정을 정리합니다.",
  "",
  "### 1-1-1. DOM 좌표 계산",
  "",
  "가상 스크롤이 없어서 각 헤딩의 실제 세로 좌표를 바로 읽을 수 있습니다.",
  "",
  ...Array.from({ length: 8 }, (_, idx) => {
    const n = idx + 2;
    const extra = n === 7 ? "특수키워드_오르카미니맵을 포함한 본문 설명입니다." : `${n}번째 장의 첫 번째 본문 문단입니다. 미리보기 카드에 1~2줄로 표시됩니다.`;
    return [
      `## ${n}. ${n}번째 장`,
      "",
      extra,
      "",
      `${n}장의 두 번째 문단입니다. 스크롤 길이를 충분히 확보해 위아래로 이동할 수 있게 합니다.`,
      "",
      `${n}장의 세 번째 문단입니다. 화면을 넘기는 충분한 분량을 만듭니다.`,
    ].join("\n");
  }),
].join("\n\n") + "\n";

const plainNote = [
  "헤딩이 하나도 없는 짧은 메모 첫 문단입니다. 두 번째 문장은 미리보기로 이어집니다.",
  "",
  "두 번째 문단에서는 장보기 목록과 오늘 처리할 일을 적어 둡니다.",
  "",
  "세 번째 문단은 마지막 메모입니다.",
].join("\n") + "\n";

const sideNote = [
  "# 보조 패인 문서",
  "",
  "보조 패인 첫 섹션 본문입니다.",
  "",
  "## 보조 둘째 섹션",
  "",
  ...Array.from({ length: 12 }, (_, i) => `보조 패인 ${i + 1}번째 긴 문단입니다. 스크롤 테스트용 본문입니다.`).join("\n\n").split("\n"),
  "",
  "## 보조 마지막 섹션",
  "",
  "보조 패인 끝부분 내용입니다.",
].join("\n") + "\n";

const env = await launchApp({
  open: "긴 글",
  files: {
    "긴 글.md": longDoc,
    "짧은 메모.md": plainNote,
    "보조 글.md": sideNote,
  },
});

const { page, logs } = env;
const tree = page.getByRole("navigation", { name: "글 목록" });
const outline = page.getByRole("navigation", { name: "목차" });
const rail = page.getByTestId("scroll-rail").first();
const popover = page.getByTestId("scroll-peek-popover");

await sleep(400);

// 1. 평소(닫힘): 우측 끝에 세로 눈금 바 표시, 계층별 길이 구분, 활성 눈금 강조
assert(await rail.isVisible(), "평소에도 우측 눈금 미니맵 레일이 보인다");
assert((await rail.getAttribute("data-minimap-mode")) === "heading", "헤딩이 있는 문서는 heading 모드로 동작한다");
assert((await popover.count()) === 0, "마우스를 올리기 전에는 미리보기 팝오버가 닫혀 있다");

const tickMeta = await rail.locator("[data-testid='minimap-tick']").evaluateAll((els) =>
  els.map((el) => ({
    level: Number(el.getAttribute("data-level")),
    active: el.getAttribute("data-active") === "true",
    width: el.getBoundingClientRect().width,
    height: el.getBoundingClientRect().height,
  })),
);
assert(tickMeta.length === 11, `헤딩 수(11개)만큼 눈금이 그려진다 (${tickMeta.length})`);
const h1 = tickMeta.find((t) => t.level === 1);
const h2Idle = tickMeta.find((t) => t.level === 2 && !t.active);
const h3Idle = tickMeta.find((t) => t.level === 3 && !t.active);
assert(h1 && h2Idle && h3Idle && h1.width > h2Idle.width && h2Idle.width > h3Idle.width, `상위 헤딩일수록 눈금이 길다 (H1:${h1?.width}, H2:${h2Idle?.width}, H3:${h3Idle?.width})`);
const activeTick = tickMeta.find((t) => t.active);
assert(activeTick && activeTick.height >= 3, `현재 활성 눈금이 굵고 진하게 강조된다 (height=${activeTick?.height})`);
await page.screenshot({ path: path.join(OUT, "scroll-peek-closed.png") });

// 2. 호버 시 플로팅 미리보기 팝오버 + 주변 흐림 + 현재 항목 진한 제목/본문 미리보기 + 숨겨진 개수
const railBox = await rail.boundingBox();
await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height * 0.52, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
assert(await popover.isVisible(), "눈금 바에 마우스를 올리면 왼쪽에 미리보기 팝오버가 열린다");
const popoverBox = await popover.boundingBox();
assert(popoverBox.x + popoverBox.width <= railBox.x, "팝오버가 눈금 바 왼쪽에 겹치지 않고 배치된다");
assert((await popover.locator("[data-testid='minimap-preview']").count()) === 1, "현재 호버 항목에만 본문 1~2줄 미리보기가 표시된다");
const previewText = await popover.locator("[data-testid='minimap-preview']").innerText();
assert(previewText.trim().length > 5, `호버 항목 아래 본문 미리보기가 보인다 (${previewText.slice(0, 30)})`);
const hasHiddenCounts = (await popover.locator("[data-testid='minimap-more-above']").count()) > 0 || (await popover.locator("[data-testid='minimap-more-below']").count()) > 0;
assert(hasHiddenCounts, "긴 목록에서는 위/아래 숨겨진 항목 개수가 표시된다");
await page.screenshot({ path: path.join(OUT, "scroll-peek-hover.png") });

// 3. 팝오버 항목 클릭 이동 + 좌상단 OutlinePanel 활성 상태 동기화
const targetBtn = popover.locator("[data-testid='minimap-item']").filter({ hasText: "5. 5번째 장" }).first();
if ((await targetBtn.count()) === 0) {
  await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height * 0.45);
  await sleep(250);
}
const clickable = popover.locator("[data-testid='minimap-item']").nth(3);
const clickedTitle = (await clickable.locator("div").first().innerText()).trim();
await clickable.click();
await sleep(600);
assert((await popover.count()) === 0, "항목을 클릭하면 팝오버가 닫히고 해당 위치로 이동한다");
const outlineText = await outline.innerText();
assert(outlineText.includes(clickedTitle), `클릭 이동 후 좌상단 OutlinePanel 활성 제목이 동기화된다 (${clickedTitle} / ${outlineText.replace(/\s+/g, " ")})`);
const scrollerTop = await page.locator("[data-note-scroller]").first().evaluate((el) => el.scrollTop);
assert(scrollerTop > 50, `실제로 스크롤 위치가 이동했다 (scrollTop=${Math.round(scrollerTop)})`);

// 클릭 후 다시 눈금에 올렸다가 벗어나면 팝오버가 정상적으로 자동 닫힌다 (pointerInPopoverRef 잔류 방지)
await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height * 0.4, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
await page.mouse.move(400, 400, { steps: 5 });
await sleep(320);
assert((await popover.count()) === 0, "클릭 이동 후 다시 호버했다가 벗어나면 팝오버가 깔끔하게 닫힌다");

// 4. 돋보기 빠른 필터 검색 (제목 + 본문 미리보기 검색) 및 Enter 이동
await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height * 0.3, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
const searchInput = popover.getByTestId("minimap-search-input");
await searchInput.click();
await searchInput.fill("특수키워드_오르카미니맵");
await sleep(200);
const filteredCount = await popover.locator("[data-testid='minimap-item']").count();
assert(filteredCount === 1, `본문 미리보기 키워드로도 1개 항목이 필터링된다 (${filteredCount})`);
const filteredTitle = await popover.locator("[data-testid='minimap-item']").first().innerText();
assert(filteredTitle.includes("7. 7번째 장"), `검색 결과가 7번째 장을 가리킨다 (${filteredTitle.split("\n")[0]})`);
await page.screenshot({ path: path.join(OUT, "scroll-peek-search.png") });

await searchInput.press("Enter");
await sleep(650);
assert((await popover.count()) === 0, "검색 결과에서 Enter를 누르면 이동 후 팝오버가 닫힌다");
assert((await outline.innerText()).includes("7. 7번째 장"), "검색으로 이동한 뒤 좌상단 OutlinePanel도 7번째 장으로 동기화된다");

// 검색 결과 없음 상태
await page.mouse.move(railBox.x + railBox.width / 2, railBox.y + railBox.height * 0.3, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
await popover.getByTestId("minimap-search-input").click();
await popover.getByTestId("minimap-search-input").fill("존재하지않는항목XYZ");
await sleep(150);
assert((await popover.innerText()).includes("일치하는 항목이 없어요"), "검색 결과가 없으면 안내 문구를 표시한다");
await popover.getByTestId("minimap-search-input").press("Escape");
await sleep(200);
assert((await popover.count()) === 0, "Esc를 누르면 검색 팝오버가 닫힌다");

// 5. FindBar(우상단 z-30) 및 바꾸기 확장 상태와 겹침 없음 확인
await page.keyboard.press(`${MOD}+f`);
await sleep(250);
const findBar = page.getByRole("search", { name: "글 안에서 찾기" });
assert(await findBar.isVisible(), "FindBar가 열린다");
await findBar.getByLabel("바꾸기").check();
await sleep(150);
const findBox = await findBar.boundingBox();
const railBoxWithFind = await rail.boundingBox();
assert(findBox.x + findBox.width <= railBoxWithFind.x + 2, "FindBar와 우측 눈금 레일이 겹치지 않는다");
await page.mouse.move(railBoxWithFind.x + railBoxWithFind.width / 2, railBoxWithFind.y + 4, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
assert(await popover.isVisible(), "FindBar가 열린 상태에서도 팝오버가 정상 표시된다");
const popBoxWithFind = await popover.boundingBox();
assert(popBoxWithFind.y >= findBox.y + findBox.height, `팝오버가 확장된 FindBar 아래로 피해 겹치지 않는다 (popTop=${Math.round(popBoxWithFind.y)}, findBottom=${Math.round(findBox.y + findBox.height)})`);
await page.keyboard.press("Escape");
await page.mouse.move(400, 400);
await sleep(300);

// 6. 헤딩이 없는 짧은 문서 폴백 확인
await tree.getByText("짧은 메모", { exact: true }).click();
await sleep(400);
assert(await rail.isVisible(), "헤딩 없는 짧은 메모에서도 눈금 바가 표시된다");
assert((await rail.getAttribute("data-minimap-mode")) === "block", "헤딩 없는 문서는 block 폴백 모드로 동작한다");
const blockTicks = await rail.locator("[data-testid='minimap-tick']").count();
assert(blockTicks === 3, `문단 수(3개)만큼 폴백 눈금이 표시된다 (${blockTicks})`);
const plainRailBox = await rail.boundingBox();
await page.mouse.move(plainRailBox.x + plainRailBox.width / 2, plainRailBox.y + 4, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
assert(await popover.isVisible(), "헤딩 없는 문서에서도 호버 미리보기가 열린다");
assert((await popover.innerText()).includes("헤딩이 하나도 없는 짧은 메모"), "폴백 문단 내용이 미리보기에 보인다");
await page.mouse.move(400, 400);
await sleep(300);

// 7. 분할 화면(SidePane) 독립 동작 확인
await tree.getByText("긴 글", { exact: true }).click();
await sleep(400);
const mainBox = await page.locator("main").boundingBox();
await tree.getByText("보조 글", { exact: true }).hover();
await page.mouse.down();
await page.mouse.move(mainBox.x + mainBox.width * 0.85, mainBox.y + mainBox.height * 0.5, { steps: 6 });
await page.mouse.up();
await sleep(600);
const rails = page.getByTestId("scroll-rail");
assert((await rails.count()) === 2, `분할 화면에서 메인·보조 패인 각각에 눈금 레일이 표시된다 (${await rails.count()})`);
const sideRailBox = await rails.nth(1).boundingBox();
await page.mouse.move(sideRailBox.x + sideRailBox.width / 2, sideRailBox.y + sideRailBox.height * 0.85, { steps: 5 });
await popover.waitFor({ state: "visible", timeout: 3000 });
assert(await popover.isVisible(), "보조 패인 눈금 바에 마우스를 올리면 보조 패인 미리보기 팝오버가 열린다");
assert((await popover.innerText()).includes("보조 마지막 섹션"), "보조 패인 팝오버에 보조 문서 헤딩이 표시된다");
await popover.locator("[data-testid='minimap-item']").filter({ hasText: "보조 마지막 섹션" }).click();
await sleep(500);
const sideScrollTop = await page.locator("[data-note-scroller]").nth(1).evaluate((el) => el.scrollTop);
assert(sideScrollTop > 50, `보조 패인 항목 클릭으로 보조 패인이 스크롤된다 (scrollTop=${Math.round(sideScrollTop)})`);
await page.keyboard.press(`${MOD}+\\`);
await sleep(300);

// 8. 타자기 조명 모드(lampMode)에서는 눈금 레일 숨김 확인
await page.keyboard.press(`${MOD}+Shift+L`);
await sleep(400);
assert((await page.getByTestId("scroll-rail").count()) === 0, "타자기 조명 모드에서는 눈금 레일이 숨겨진다");
await page.keyboard.press("Escape");
await sleep(400);
assert((await page.getByTestId("scroll-rail").count()) === 1, "타자기 조명 모드를 끄면 눈금 레일이 다시 나타난다");

assert(logs.length === 0, `콘솔 오류/경고 없음 ${logs.join(" | ")}`);
await env.close();
