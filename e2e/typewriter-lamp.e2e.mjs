// 타자기 조명 모드(레일·슬라이딩 램프 캐리지·원뿔 조명·줄 고정 스크롤·IME·서체·소리·다크 테마)를 실제 앱에서 확인하고 스크린샷을 캡처한다.
// 먼저 `pnpm build`가 필요하다.
import fs from "node:fs";
import path from "node:path";

import { createReporter, launchApp, sleep } from "./helpers.mjs";

const SHOTS_DIR = "/tmp/handy-writer-lamp-shots";
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const { assert } = createReporter();
const waitFor = async (check, tries = 50) => {
  for (let i = 0; i < tries && !(await check()); i++) await sleep(100);
  return check();
};

const sampleLines = [
  "밤이 깊어질수록 방 안의 소음은 가라앉고 책상 위 작은 스탠드 불빛만 종이 위로 남았다.",
  "나는 천천히 키보드 위에 손을 얹었다. 오래된 타자기처럼 한 글자 한 글자가 또렷하게 찍히는 기분이 좋았다.",
  "어젯밤 적어 둔 첫 문장을 다시 읽어 보며, 이야기가 어디로 흘러가야 할지 잠시 숨을 골랐다.",
  "창밖의 바람이 유리를 가볍게 두드렸다. 이제 정말 다음 문장을 쓸 차례였다.",
  "비가 그친 뒤의 골목에는 아직 젖은 아스팔트 냄새가 남아 있었고, 가로등은 멀리서 번져 보였다.",
  "Someone had broken into my apartment again.",
];

const env = await launchApp({
  open: "타자기",
  files: {
    "타자기.md": sampleLines.join("\n\n") + "\n",
    "다른 글.md": "다른 글\n",
  },
});

const { page, ime, logs } = env;
const mod = process.platform === "darwin" ? "Meta" : "Control";
const moveToDocEnd = async (p) => {
  await p.locator(".note-prose p").last().click();
  await p.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await p.keyboard.press("End");
};

// AudioContext 호출 및 IME composition 이벤트 계측(reload 이후에도 유지)
await page.addInitScript(() => {
  window.__hwAudioCreated = 0;
  window.__composition = { starts: 0, ends: 0 };
  document.addEventListener("compositionstart", () => window.__composition.starts++, true);
  document.addEventListener("compositionend", () => window.__composition.ends++, true);
  const Original = window.AudioContext;
  if (!Original) return;
  window.AudioContext = class extends Original {
    constructor(...args) {
      super(...args);
      window.__hwAudioCreated += 1;
    }
  };
});
await page.reload();
await page.click("nav[aria-label='글 목록'] >> text=타자기");
await page.waitForSelector(".note-prose");

const scroller = page.locator("[data-note-scroller]");
const rail = page.getByTestId("typewriter-lamp-rail");
const carriage = page.getByTestId("typewriter-lamp-carriage");
const controls = page.getByRole("toolbar", { name: "타자기 조명 모드" });

const getCarriageCenterX = () =>
  carriage.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2;
  });

const getCaretAndRail = () =>
  page.evaluate(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0).cloneRange();
    range.collapse(true);
    let rect = range.getBoundingClientRect();
    if (rect.height === 0) {
      const node = range.startContainer;
      const el = node.nodeType === 1 ? node : node.parentElement;
      if (el) rect = el.getBoundingClientRect();
    }
    const railRect = document.querySelector("[data-testid='typewriter-lamp-rail']")?.getBoundingClientRect();
    if (!railRect) return null;
    return {
      caretBottom: rect.bottom,
      caretRight: rect.right,
      railTop: railRect.top,
      gap: railRect.top - rect.bottom,
    };
  });

const waitForToastsGone = () =>
  page
    .waitForFunction(() => document.querySelectorAll("[data-sonner-toast]").length === 0, null, { timeout: 4500 })
    .catch(() => {});

// ── 01. Before: 기존 집중 모드 캡처 ──
await moveToDocEnd(page);
await sleep(150);
await page.keyboard.press(`${mod}+Shift+D`);
assert(await waitFor(async () => (await page.locator("nav[aria-label='글 목록']").count()) === 0), "기존 집중 모드가 정상적으로 켜진다");
await moveToDocEnd(page);
await waitForToastsGone();
await sleep(200);
await page.screenshot({ path: path.join(SHOTS_DIR, "01-before-focus.png") });

// ── 상호 배타 전환: 집중 모드 -> 타자기 조명 모드 ──
await page.keyboard.press(`${mod}+Shift+L`);
assert(await waitFor(() => rail.isVisible()), "타자기 조명 모드 레일이 나타난다");
assert(await carriage.isVisible(), "타자기 조명 모드 램프 캐리지가 나타난다");
assert(await controls.isVisible(), "우상단 타자기 조명 모드 컨트롤이 보인다");
assert((await page.getByRole("button", { name: "집중 모드 끄기" }).count()) === 0, "타자기 조명 모드로 전환하면 집중 모드는 해제된다");
assert((await page.evaluate(() => localStorage.getItem("handy-writer:typewriter-lamp-mode"))) === "1", "타자기 조명 모드 상태가 저장된다");

// ── 02. After: 오른쪽 끝 타이핑 중 ──
await moveToDocEnd(page);
await sleep(200);
await page.keyboard.type(" — the latch was open.", { delay: 18 });
await sleep(550);

const rightX = await getCarriageCenterX();
const rightMetrics = await getCaretAndRail();
assert(rightX > 720, `문장 오른쪽 끝에서 캐리지가 오른쪽으로 이동한다 (${Math.round(rightX)}px)`);
assert(rightMetrics && rightMetrics.gap >= 6 && rightMetrics.gap <= 44, `커서가 레일 위 적정 간격에 위치한다 (${rightMetrics ? Math.round(rightMetrics.gap) : "null"}px)`);
assert((await page.evaluate(() => window.__hwAudioCreated)) > 0, "타자기 조명 모드 기본 사운드 ON에서 AudioContext가 생성된다");

await waitForToastsGone();
await sleep(150);
await page.screenshot({ path: path.join(SHOTS_DIR, "02-after-lamp-right.png") });

// ── 03. After: 엔터 줄바꿈 캐리지 리턴 (왼쪽 복귀 + 이전 줄 위로 스크롤) ──
const scrollBeforeEnter = await scroller.evaluate((el) => el.scrollTop);
await page.keyboard.press("Enter");
await sleep(180);
await page.keyboard.type("At least the kettle was still warm.", { delay: 18 });
// 다시 왼쪽으로 돌아가도록 새 줄 짧게 입력
await page.keyboard.press("Enter");
await sleep(180);
await page.keyboard.type("At lea", { delay: 25 });
await sleep(600);

const leftX = await getCarriageCenterX();
const scrollAfterEnter = await scroller.evaluate((el) => el.scrollTop);
assert(leftX < rightX - 180, `엔터 줄바꿈 후 캐리지가 왼쪽으로 리턴한다 (right=${Math.round(rightX)} -> left=${Math.round(leftX)})`);
assert(scrollAfterEnter > scrollBeforeEnter + 10, `줄바꿈 후 이전 줄이 위로 스크롤된다 (${Math.round(scrollBeforeEnter)} -> ${Math.round(scrollAfterEnter)})`);
await page.screenshot({ path: path.join(SHOTS_DIR, "03-after-lamp-return-left.png") });

// ── 한글 IME 조합 입력 중 안정성 확인 ──
const imeBefore = await ime.counts();
await ime.type(" ");
await ime.compose("타자기조명", { commitLast: true });
await sleep(300);
const imeAfter = await ime.counts();
assert(imeAfter.starts >= imeBefore.starts + 1 && (await page.innerText(".note-prose")).includes("타자기조명"), "한글 IME 조합 입력이 깨지지 않고 이어진다");
const imeX = await getCarriageCenterX();
assert(Number.isFinite(imeX) && imeX > leftX, `IME 입력 후 램프 캐리지가 오른쪽으로 추적한다 (${Math.round(leftX)} -> ${Math.round(imeX)})`);

// ── 수동 마우스 휠 스크롤 존중 확인 ──
const scrollBeforeWheel = await scroller.evaluate((el) => el.scrollTop);
await page.mouse.move(640, 320);
await page.mouse.wheel(0, -280);
await sleep(350);
const scrollAfterWheel = await scroller.evaluate((el) => el.scrollTop);
assert(scrollAfterWheel < scrollBeforeWheel - 60, `마우스 휠로 위를 읽을 때 강제로 끌어내리지 않는다 (${Math.round(scrollBeforeWheel)} -> ${Math.round(scrollAfterWheel)})`);

// 다시 타이핑하면 레일 위로 복귀
await page.keyboard.type("!");
await sleep(450);
const scrollAfterResume = await scroller.evaluate((el) => el.scrollTop);
assert(scrollAfterResume > scrollAfterWheel + 60, `다시 타이핑하면 레일 위로 자연스럽게 복귀한다 (${Math.round(scrollAfterWheel)} -> ${Math.round(scrollAfterResume)})`);

// ── 우상단 컨트롤: 서체 토글 · 사운드 토글 ──
const fontBtn = controls.getByRole("button", { name: "타자기 서체" });
const soundBtn = controls.getByRole("button", { name: "타자기 소리" });
const fontBefore = await page.locator(".note-prose").evaluate((el) => getComputedStyle(el).fontFamily);
await fontBtn.click();
await sleep(100);
const fontAfter = await page.locator(".note-prose").evaluate((el) => getComputedStyle(el).fontFamily);
assert(fontBefore !== fontAfter && (await page.evaluate(() => localStorage.getItem("handy-writer:typewriter-lamp-font"))) === "0", "타자기 서체 토글이 본문 서체를 바꾼다");
await fontBtn.click();
await sleep(100);

await soundBtn.click();
assert((await page.evaluate(() => localStorage.getItem("handy-writer:sound-lamp-typing"))) === "0", "소리 토글 OFF가 저장된다");
await soundBtn.click();
assert((await page.evaluate(() => localStorage.getItem("handy-writer:sound-lamp-typing"))) === "1", "소리 토글 ON이 저장된다");

// ── 04. After: 다크 테마 타자기 조명 모드 ──
await page.keyboard.press(`${mod}+,`);
const settings = page.getByRole("dialog", { name: "설정" });
await settings.waitFor();
await settings.getByRole("radio", { name: "어둡게" }).click();
await page.keyboard.press("Escape");
await settings.waitFor({ state: "detached" });
await waitFor(() => page.evaluate(() => document.documentElement.classList.contains("dark")));
assert(await rail.isVisible(), "설정 창을 Esc로 닫아도 타자기 조명 모드는 유지된다");
await moveToDocEnd(page);
await waitForToastsGone();
await sleep(300);
await page.screenshot({ path: path.join(SHOTS_DIR, "04-after-lamp-dark.png") });

// ── Esc로 나가기 & 탭 막대 버튼 진입 확인 ──
await page.keyboard.press("Escape");
assert(await waitFor(async () => (await page.locator("nav[aria-label='글 목록']").count()) === 1), "Esc로 타자기 조명 모드를 나간다");
assert((await page.evaluate(() => localStorage.getItem("handy-writer:typewriter-lamp-mode"))) === "0", "나간 뒤 상태가 저장된다");

await page.getByRole("button", { name: "타자기 조명 모드", exact: true }).click();
assert(await waitFor(() => rail.isVisible()), "탭 막대 램프 버튼으로 다시 진입한다");
await controls.getByRole("button", { name: "타자기 조명 모드 끄기" }).click();
assert(await waitFor(async () => (await page.locator("nav[aria-label='글 목록']").count()) === 1), "우상단 나가기 버튼으로 종료한다");

assert(logs.length === 0, `콘솔 오류 없음 ${logs.join(" | ")}`);
await env.close();
