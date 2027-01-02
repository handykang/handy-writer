// 전후 비교용 화면 캡처. 견본 글(scripts/demo-content.mjs)만 쓰고, 창은 숨긴 채 찍는다.
//   node scripts/bench/ui-shots.mjs --app <빌드한 저장소 폴더> --out <폴더> [장면 이름…]
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { _electron } from "playwright-core";

import { FILES, HYEOPJAE, MANUSCRIPTS } from "../demo-content.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const electronPath = createRequire(import.meta.url)("electron");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { app: { type: "string", default: ROOT }, out: { type: "string" } } });
const target = path.resolve(values.app);
const out = path.resolve(values.out);
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const WIDE = { width: 1280, height: 820 };
const NARROW = { width: 860, height: 640 };
const FIXED_NOW = new Date("2026-10-19T09:00:00+09:00");

function makeWorkspace(files) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "hw-shots-ws-"));
  const git = (args, date) =>
    execFileSync("git", ["-c", "user.name=한결", "-c", "user.email=hangyeol@example.com", ...args], { cwd: workspace, stdio: "ignore", env: { ...process.env, ...(date && { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }) } });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(workspace, file)), { recursive: true });
    fs.writeFileSync(path.join(workspace, file), text);
  };
  for (const [file, text] of Object.entries(files)) write(file, text);
  if (!files[HYEOPJAE.path]) return workspace;
  fs.mkdirSync(path.join(workspace, "attachments"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts/demo/hyeopjae.png"), path.join(workspace, "attachments/협재.png"));
  write(".handy-writer/manuscripts.json", `${JSON.stringify(MANUSCRIPTS, null, 2)}\n`);
  write(".handy-writer/templates/더 알아보기.md", "---\nname: 더 알아보기\ntitle: 더 알아보기\nfields:\n  - { key: topic, label: 주제, type: text, required: false }\n  - { key: depth, label: 분량, type: select, options: [짧게, 보통, 자세히], default: 보통 }\ncontext: section\nweb: true\n---\n'{{topic}}'에 대해 {{depth}} 분량으로 써 주세요.\n");
  git(["init", "-q", "-b", "main"]);
  fs.rmSync(path.join(workspace, HYEOPJAE.path));
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "제주 여행기 원고 시작"], "2026-10-10T20:00:00");
  for (const version of HYEOPJAE.versions) {
    write(HYEOPJAE.path, version.text);
    git(["add", "-A"]);
    git(["commit", "-q", "-m", version.message], version.date);
  }
  return workspace;
}

const SAMPLE = { ...FILES, [HYEOPJAE.path]: HYEOPJAE.versions[0].text };

async function launch({ files = SAMPLE, settings = {}, size = WIDE, note = HYEOPJAE.path, workspace: useWorkspace = true, env = {}, fixedTime = true } = {}) {
  const workspace = makeWorkspace(files);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "hw-shots-ud-"));
  fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify(useWorkspace ? { workspaceRoot: workspace, legacyDefaultsSeeded: true } : {}));
  const app = await _electron.launch({
    executablePath: electronPath,
    args: [target, "--no-sandbox", "--disable-gpu", "--lang=ko-KR", "--force-color-profile=srgb", `--user-data-dir=${userData}`],
    env: { ...process.env, HANDY_WRITER_E2E: "1", HANDY_WRITER_CLAUDE_PATH: path.join(ROOT, "e2e/fake-claude.mjs"), FAKE_CLAUDE_LOG: path.join(userData, "fake-claude.log"), ...env },
  });
  const page = await app.firstWindow();
  await page.setViewportSize(size);
  if (fixedTime) await page.clock.setFixedTime(FIXED_NOW);
  await page.evaluate((entries) => entries.forEach(([key, value]) => localStorage.setItem(`handy-writer:${key}`, value)), Object.entries({ onboarded: "1", "spellcheck-online": "false", theme: "light", "last-note": note, tabs: JSON.stringify([note]), ...settings }));
  await page.reload();
  await page.waitForLoadState("load");
  await sleep(1800);
  return { app, page, workspace };
}

const tab = (page, name) => page.getByRole("tablist", { name: "패널 보기" }).getByRole("tab", { name }).click();
const command = async (page, name) => {
  await page.keyboard.press(`${MOD}+Shift+P`);
  await page.getByLabel("검색어").fill(`>${name}`);
  await sleep(300);
  await page.keyboard.press("Enter");
  await sleep(700);
};
const PRACTICE = "퇴고 연습.md";
const settingsAt = (section) => async ({ page }) => {
  await page.keyboard.press(`${MOD}+Comma`);
  await page.getByRole("dialog", { name: "설정" }).waitFor();
  if (section) await page.getByRole("navigation", { name: "설정 분류" }).getByRole("button", { name: section }).click();
};
const openExport = async ({ page }) => {
  await page.getByRole("button", { name: "내보내기", exact: true }).click();
  await page.getByRole("menuitem", { name: /PDF/ }).click();
  await sleep(1500);
};

const openRevise = async ({ page }) => {
  await tab(page, "AI");
  await page.getByRole("region", { name: "AI 도우미" }).getByRole("button", { name: "퇴고", exact: true }).click();
  await page.getByRole("dialog", { name: "퇴고 결과" }).waitFor();
};

/** 장면: [앱을 여는 조건, 조작] */
const SCENES = {
  "welcome": [{ workspace: false }],
  "onboarding": [{ settings: { onboarded: "" } }, async ({ page }) => { await page.evaluate(() => localStorage.removeItem("handy-writer:onboarded")); await page.reload(); await page.getByRole("dialog", { name: "Handy Writer 시작 안내" }).waitFor(); }],
  "empty": [{ files: { ".keep": "" } }],
  "write-light": [{}],
  "write-dark": [{ settings: { theme: "dark" } }],
  "write-narrow": [{ size: NARROW }],
  "write-en": [{ settings: { locale: "en" } }],
  "write-ja": [{ settings: { locale: "ja" } }],
  "write-zh": [{ settings: { locale: "zh" } }],
  "slash-menu": [{ note: "스크래치.md" }, async ({ page }) => { await page.locator(".note-prose p").last().click(); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.type("/"); await page.getByRole("listbox").waitFor(); }],
  "bubble-toolbar": [{}, async ({ page }) => { await page.locator(".note-prose p").first().click({ clickCount: 3 }); await sleep(500); }],
  "find": [{}, async ({ page }) => { await page.keyboard.press(`${MOD}+f`); await page.getByRole("search", { name: "글 안에서 찾기" }).getByLabel("찾을 말").fill("바다"); }],
  "goal": [{}, async ({ page }) => { await page.getByRole("button", { name: /^글자 수/ }).click(); }],
  "palette": [{}, async ({ page }) => { await page.keyboard.press(`${MOD}+Shift+P`); }],
  "search": [{}, async ({ page }) => { await page.keyboard.press(`${MOD}+k`); await page.getByLabel("검색어").fill("협재 바다"); await sleep(1200); }],
  "spell-panel": [{ note: PRACTICE }, async ({ page }) => tab(page, /맞춤법/)],
  "files-panel": [{}, async ({ page }) => tab(page, /첨부/)],
  "ai-panel": [{}, async ({ page }) => tab(page, "AI")],
  "ai-panel-dark": [{ settings: { theme: "dark" } }, async ({ page }) => tab(page, "AI")],
  "ai-error": [{ env: { FAKE_CLAUDE_LOGGED_OUT: "1" } }, async ({ page }) => tab(page, "AI")],
  "template-editor": [{}, async ({ page }) => { await tab(page, "AI"); await page.getByRole("button", { name: /템플릿 만들기|새 템플릿/ }).first().click(); }],
  "git-panel": [{}, async ({ page }) => { await page.getByRole("button", { name: "Git 상태" }).click(); await sleep(1000); }],
  "history": [{}, async ({ page }) => { await page.getByRole("button", { name: "기록", exact: true }).click(); await sleep(2000); }],
  "export": [{}, openExport],
  "export-dark": [{ settings: { theme: "dark" } }, openExport],
  "manuscript": [{}, async ({ page }) => { await page.getByRole("navigation", { name: "글 목록" }).getByRole("button", { name: "제주 여행기", exact: true }).click({ button: "right" }); await page.getByRole("menuitem", { name: "원고로 보기" }).click(); await sleep(800); }],
  "tree-menu": [{}, async ({ page }) => { await page.getByRole("navigation", { name: "글 목록" }).getByRole("button", { name: "제주 여행기", exact: true }).click({ button: "right" }); }],
  "graph": [{ fixedTime: false }, async ({ page }) => { await page.getByRole("button", { name: "그래프 보기" }).click(); await sleep(4000); }],
  "draft": [{}, async ({ page }) => { await command(page, "AI로 초안"); await page.locator("#draft-topic").fill("제주 협재 해변의 하루를 담은 여행 에세이"); }],
  "extract": [{}, async ({ page }) => command(page, "링크에서 글")],
  "settings-general": [{}, settingsAt()],
  "settings-look": [{}, settingsAt("화면")],
  "settings-look-dark": [{ settings: { theme: "dark" } }, settingsAt("화면")],
  "settings-editing": [{}, settingsAt("편집")],
  "settings-select": [{}, async (session) => { await settingsAt()(session); await session.page.getByLabel("언어", { exact: true }).click(); await sleep(400); }],
  "shortcuts": [{}, async ({ page }) => { await page.keyboard.press(`${MOD}+Slash`); }],
  "help": [{}, async ({ page }) => { await page.keyboard.press("F1"); await sleep(800); }],
  "log": [{}, async ({ page }) => { await page.evaluate(() => window.api.log.add({ level: "error", source: "저장", message: "저장 공간이 부족해요" })); await sleep(300); await page.getByRole("button", { name: /로그|오류/ }).last().click(); }],
  "focus": [{}, async ({ page }) => { await page.locator(".note-prose p", { hasText: "해가 완전히 지고 나서도" }).click(); await sleep(500); await page.keyboard.press(`${MOD}+Shift+D`); await sleep(3500); }],
  "lamp": [{}, async ({ page }) => { await page.locator(".note-prose p", { hasText: "해가 기울기 시작하면" }).click(); await sleep(500); await page.keyboard.press(`${MOD}+Shift+L`); await sleep(3500); }],
  "conflict": [{}, async ({ page, workspace }) => { await page.locator(".note-prose p").first().click(); await page.keyboard.type("내가 쓴 말. "); fs.appendFileSync(path.join(workspace, HYEOPJAE.path), "\n바깥에서 고친 말.\n"); await sleep(1500); }],
  "save-error": [{}, async ({ page, workspace }) => { const folder = path.dirname(path.join(workspace, HYEOPJAE.path)); fs.chmodSync(folder, 0o555); await page.locator(".note-prose p").first().click(); await page.keyboard.type("쓸 수 없는 폴더. "); await sleep(1500); fs.chmodSync(folder, 0o755); }],
  "revise-setup": [{}, openRevise],
  "revise-running": [{}, async (session) => { await openRevise(session); await session.page.getByRole("dialog", { name: "퇴고 결과" }).getByRole("button", { name: "전체 퇴고" }).click(); await session.page.getByTestId("revise-floating-hud").waitFor(); }],
  "code-language": [{ note: "코드 예시.md" }, async ({ page }) => { await page.locator(".code-block-language").first().click(); await sleep(400); }],
};

const wanted = positionals.length ? positionals : Object.keys(SCENES);
const failed = [];
const queue = [...wanted];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let name; (name = queue.shift()); ) {
      const [options, act] = SCENES[name];
      let session;
      try {
        session = await launch(options);
        await act?.(session);
        await sleep(600);
        await session.page.mouse.move(640, 815);
        await session.page.screenshot({ path: path.join(out, `${name}.png`), caret: "hide" });
      } catch (error) {
        failed.push(name);
        console.log(`FAIL ${name}: ${String(error.message).split("\n").slice(0, 3).join(" | ")}`);
        await session?.page.screenshot({ path: path.join(out, `${name}-FAILED.png`) }).catch(() => {});
      }
      await session?.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    }
  }),
);
console.log(`${wanted.length - failed.length}/${wanted.length}장 저장: ${out}`);
if (failed.length) process.exitCode = 1;
