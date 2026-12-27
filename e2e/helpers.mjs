import { createRequire } from "node:module";
import { _electron as electron } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const electronPath = createRequire(import.meta.url)("electron");
export const ROOT = path.resolve(import.meta.dirname, "..");
export const OUT = path.join(ROOT, "test-results");
fs.mkdirSync(OUT, { recursive: true });

/**
 * 누르는 키와 화면 표기를 플랫폼에 맞춘다. 앱 단축키의 Mod는 맥에서 ⌘(Meta), 그 밖에서 Ctrl이다.
 * 탭 옮기기(Ctrl+Tab)는 맥에서도 Ctrl이므로 MOD를 쓰지 않는다.
 */
export const IS_MAC = process.platform === "darwin";
export const MOD = IS_MAC ? "Meta" : "Control";
/** 글 맨 앞·맨 끝으로 가는 키 (맥에는 Ctrl+Home·End가 없다) */
export const DOC_START = IS_MAC ? "Meta+ArrowUp" : "Control+Home";
export const DOC_END = IS_MAC ? "Meta+ArrowDown" : "Control+End";
/** 줄 맨 앞·맨 끝으로 가고 고르는 키 (맥에서 Home·End는 스크롤, Shift+Home·End는 글 전체 선택이다) */
export const LINE_START = IS_MAC ? "Meta+ArrowLeft" : "Home";
export const LINE_END = IS_MAC ? "Meta+ArrowRight" : "End";
export const SELECT_LINE_START = `Shift+${LINE_START}`;
export const SELECT_LINE_END = `Shift+${LINE_END}`;
/** CDP Input.dispatchKeyEvent의 modifiers 값 (Ctrl 2, Meta 4) */
export const MOD_CDP = IS_MAC ? 4 : 2;
/** 화면에 보이는 단축키 글자: 맥은 mac, 그 밖은 other */
export const shortcutText = ({ mac, other }) => (IS_MAC ? mac : other);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createReporter() {
  return {
    ok: (message) => console.log("ok  :", message),
    assert(condition, message) {
      if (!condition) {
        console.log("FAIL:", message);
        process.exitCode = 1;
      } else {
        console.log("ok  :", message);
      }
    },
  };
}

const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

/** 한글 음절 하나를 IME가 거치는 단계로 쪼갠다: 콜 → ㅋ, 코, 콜 */
export function compositionSteps(syllable) {
  const code = syllable.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return [syllable];
  const cho = Math.floor(code / 588);
  const jung = Math.floor((code % 588) / 28);
  const jong = code % 28;
  const steps = [CHO[cho], String.fromCharCode(0xac00 + cho * 588 + jung * 28)];
  if (jong) steps.push(syllable);
  return steps;
}

/** E2E 실행 환경변수. 기본으로 창을 숨기고, HANDY_WRITER_E2E_SHOW=1이면 창을 띄워 디버깅한다. */
export function e2eLaunchEnv(extraEnv = {}) {
  return { ...process.env, HANDY_WRITER_E2E: "1", ...extraEnv };
}

/** 작업 폴더와 사용자 데이터 폴더를 만들고 앱을 띄운다. `files`는 { 상대경로: 내용 } */
export async function launchApp({ files = {}, open, env: extraEnv = {}, onboarding = false, setup, legacyDefaults = false } = {}) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "hw-ws-"));
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), "hw-ud-"));
  // legacyDefaults: 예전 버전에서 업데이트한 설치처럼 시작해서, 예전 기본 템플릿·퇴고 기준이 작업 폴더로 옮겨지게 한다.
  fs.writeFileSync(path.join(ud, "config.json"), JSON.stringify(legacyDefaults ? { workspaceRoot: ws } : { workspaceRoot: ws, legacyDefaultsSeeded: true }));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true });
    fs.writeFileSync(path.join(ws, rel), content);
  }

  // 앱을 띄우기 전에 작업 폴더를 더 손봐야 할 때 (git 기록 만들기 등)
  setup?.(ws, ud);

  const aiLog = path.join(ud, "fake-claude.log");
  const app = await electron.launch({
    executablePath: electronPath,
    args: [ROOT, "--no-sandbox", "--disable-gpu", "--lang=ko-KR", `--user-data-dir=${ud}`],
    env: e2eLaunchEnv({ HANDY_WRITER_CLAUDE_PATH: path.join(ROOT, "e2e", "fake-claude.mjs"), FAKE_CLAUDE_LOG: aiLog, ...extraEnv }),
  });
  const page = await app.firstWindow();
  const logs = [];
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForSelector("nav[aria-label='글 목록']");
  // 처음 실행이면 시작 안내가 뜬다. 안내를 시험하는 테스트(onboarding: true)가 아니면 닫는다 (다시 뜨지 않는다).
  if (!onboarding) {
    const tour = page.getByRole("dialog", { name: "Handy Writer 시작 안내" });
    await tour.waitFor({ timeout: 3000 }).catch(() => {});
    if (await tour.isVisible()) await tour.getByRole("button", { name: "안내 닫기" }).click();
  }
  if (open) {
    await page.click(`nav[aria-label='글 목록'] >> text=${open}`);
    await page.waitForSelector(".note-prose");
  }

  // 한글 입력기(IME)가 보내는 것과 같은 composition 이벤트를 흘려보낸다.
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    window.__composition = { starts: 0, ends: 0 };
    document.addEventListener("compositionstart", () => window.__composition.starts++, true);
    document.addEventListener("compositionend", () => window.__composition.ends++, true);
  });
  const ime = {
    type: (text) => cdp.send("Input.insertText", { text }),
    /** 조합 중인 글자를 바꾼다 (확정하지 않는다) */
    set: (text) => cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length }),
    /** 낱말을 한 글자씩 조합하며 입력한다. commitLast가 false면 마지막 글자는 조합 중으로 둔다. */
    async compose(word, { commitLast = true } = {}) {
      const syllables = [...word];
      for (let i = 0; i < syllables.length; i++) {
        for (const step of compositionSteps(syllables[i])) await ime.set(step);
        if (i < syllables.length - 1 || commitLast) await ime.type(syllables[i]);
      }
    },
    counts: () => page.evaluate(() => ({ ...window.__composition })),
  };
  /** 조합 중에 브라우저가 보내는 것과 같은 Enter(isComposing, keyCode 229) */
  const composingEnter = (selector) =>
    page.evaluate((sel) => {
      document.querySelector(sel).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 229, isComposing: true, bubbles: true, cancelable: true }));
    }, selector);

  /** 가짜 claude가 받은 호출 기록 (인자와 stdin) */
  const aiCalls = () => (fs.existsSync(aiLog) ? fs.readFileSync(aiLog, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

  return { app, page, ws, ud, logs, ime, composingEnter, aiCalls, close: () => app.close() };
}
