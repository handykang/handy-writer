// 카드마다 앱을 어디까지 조작하고 찍을지 적는다. 실행: node featuremap/map.mjs capture
const NOTE = "제주 여행기/3장 협재의 바다.md";
const NEIGHBOR = "제주 여행기/2장 한림항의 아침.md";
const PRACTICE = "퇴고 연습.md";
const POPUP_MS = 400;

const button = (page, name) => page.getByRole("button", { name, exact: true });
const panelTab = (page, name) => page.getByRole("tablist", { name: "패널 보기" }).getByRole("tab", { name });
const paragraph = (page, text) => page.locator(".note-prose p", { hasText: text });

const resetNotes = ({ page, baseUrl }) => page.request.post(`${baseUrl}/__reset`);

/** 앱이 기억해 둔 설정처럼 넣는다. 맞춤법은 앱에 든 규칙만 써서 인터넷 상태와 관계없이 같은 화면이 나온다. */
const remember = (page, settings) =>
  page.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) localStorage.setItem(`handy-writer:${key}`, value);
  }, settings);

const openNote = (note = NOTE) => ({ page }) =>
  remember(page, { onboarded: "1", "last-note": note, tabs: JSON.stringify([...new Set([NEIGHBOR, note])]) });

const waitForNote = ({ page }) => page.locator(".note-prose").waitFor();

async function runCommand(page, name) {
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByLabel("검색어").fill(`>${name}`);
  await page.waitForTimeout(POPUP_MS);
  await page.keyboard.press("Enter");
}

/** 글을 열고 `steps` 를 한 화면. */
const inNote = (steps, note) => ({
  path: "/",
  beforeOpen: openNote(note),
  afterOpen: async (step) => {
    await waitForNote(step);
    await steps?.(step.page);
  },
});

const pauseToLook = (page) => page.waitForTimeout(1200);

/** record 의 `type` 은 글 전체를 지우거나(기본) 글 맨 끝에 쓰기(append) 때문에, 문단을 누른 다음 직접 이어 쓴다. */
async function continueParagraph(page, sentence) {
  // 누른 직후에는 커서가 아직 자리 잡지 않아, 문단 끝으로 옮긴 것이 무시될 때가 있다.
  await page.waitForTimeout(POPUP_MS);
  await page.keyboard.press(process.platform === "darwin" ? "Alt+ArrowDown" : "End");
  await page.keyboard.type(` ${sentence}`, { delay: 90 });
}

async function writeWithTypo(page) {
  await continueParagraph(page, "몇일 더 머물고 싶었다.");
  await pauseToLook(page);
}

/** @type {import('@featuremap/cli').CaptureConfig} */
export default {
  viewport: { width: 1280, height: 820 },
  deviceScaleFactor: 1.5,
  concurrency: 1,
  now: "2026-10-19T09:00:00+09:00",
  beforeOpen: async (step) => {
    await resetNotes(step);
    await remember(step.page, { "spellcheck-online": "false" });
  },
  cards: {
    welcome: { path: "/", waitFor: "role=dialog[name='Handy Writer 시작 안내']", beforeOpen: ({ page }) => remember(page, { "last-note": NOTE }) },
    write: inNote(),
    blocks: inNote(async (page) => {
      await page.locator(".note-prose p").last().click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("/");
      await page.getByRole("listbox").waitFor();
    }, "스크래치.md"),
    spell: inNote((page) => panelTab(page, /맞춤법/).click(), PRACTICE),
    history: inNote(async (page) => {
      await button(page, "기록").click();
      await page.getByRole("dialog").first().waitFor();
      await page.waitForTimeout(1500);
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(1500);
    }),
    export: inNote(async (page) => {
      await button(page, "내보내기").click();
      await page.getByRole("menuitem", { name: /PDF/ }).click();
      await page.getByRole("dialog", { name: /PDF로 내보내기/ }).waitFor();
      await page.waitForTimeout(1500);
    }),
    manuscript: inNote(async (page) => {
      await page.getByRole("navigation", { name: "글 목록" }).getByRole("button", { name: "제주 여행기", exact: true }).click({ button: "right" });
      await page.getByRole("menuitem", { name: "원고로 보기" }).click();
      await page.getByRole("dialog", { name: /^원고:/ }).waitFor();
    }),
    search: inNote(async (page) => {
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByLabel("검색어").fill("협재 바다");
      await page.getByRole("option").first().waitFor();
      await page.waitForTimeout(1000);
    }),
    graph: inNote(async (page) => {
      await button(page, "그래프 보기").click();
      await page.getByLabel("고립된 글 숨기기").check();
      await page.waitForTimeout(3000);
    }),
    git: inNote(async (page) => {
      await page.locator(".note-prose p").first().click();
      await continueParagraph(page, "내일은 비양도에 들어가 보기로 했다.");
      await page.waitForTimeout(2500);
      await button(page, "Git 상태").click();
      await page.waitForTimeout(1500);
    }),
    focus: inNote(async (page) => {
      await paragraph(page, "해가 완전히 지고 나서도").click();
      // 누른 직후에는 커서가 아직 자리 잡지 않는다.
      await page.waitForTimeout(POPUP_MS);
      await page.keyboard.press("ControlOrMeta+Shift+D");
      await page.waitForTimeout(500);
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(1000);
    }),
    lamp: inNote(async (page) => {
      await paragraph(page, "해가 기울기 시작하면").click();
      await page.waitForTimeout(POPUP_MS);
      await page.keyboard.press("ControlOrMeta+Shift+L");
      await page.waitForTimeout(500);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(1000);
    }),
    ai: inNote((page) => panelTab(page, "AI").click()),
    draft: inNote(async (page) => {
      await runCommand(page, "AI로 초안");
      await page.locator("#draft-topic").fill("제주 협재 해변의 하루를 담은 여행 에세이");
    }),
    extract: inNote(async (page) => {
      await runCommand(page, "링크에서 글");
      await page.getByLabel("가져올 주소").fill("https://example.com/blog/jeju-trip");
    }),
  },
  replays: {
    "polish-and-export": {
      title: "쓰고, 다듬고, 내보내기",
      path: "/",
      deviceScaleFactor: 1,
      beforeOpen: openNote(),
      afterOpen: waitForNote,
      steps: [
        { card: "write", title: "첫 문단에 이어 쓰기", click: (page) => page.locator(".note-prose p").first(), after: writeWithTypo },
        { card: "write", title: "맞춤법 탭 열기", click: (page) => panelTab(page, /맞춤법/) },
        { card: "spell", title: "몇일을 며칠로 고치기", click: (page) => button(page, "고치기").first(), after: pauseToLook },
        { card: "spell", title: "변경 기록 열기", click: (page) => button(page, "기록"), after: pauseToLook },
        { card: "history", title: "지난 버전으로 넘기기", click: (page) => page.getByRole("button", { name: /^이전/ }), after: pauseToLook },
        { card: "history", title: "기록 닫기", click: (page) => page.getByRole("dialog").getByRole("button", { name: /닫기/ }) },
        { card: "export", title: "내보내기 누르기", click: (page) => button(page, "내보내기") },
        { card: "export", title: "PDF 고르기", click: (page) => page.getByRole("menuitem", { name: /PDF/ }), after: pauseToLook },
      ],
    },
  },
};
