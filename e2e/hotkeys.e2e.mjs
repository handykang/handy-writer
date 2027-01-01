// 앱 단축키(TanStack Hotkeys)와 대화상자 Esc 범위를 실제 앱에서 확인한다.
// 먼저 `pnpm build`가 필요하다. 리눅스에서는 `xvfb-run -a pnpm test:e2e:hotkeys`
import { createReporter, IS_MAC, launchApp, MOD, MOD_CDP, shortcutText, sleep } from "./helpers.mjs";

const { assert } = createReporter();
const env = await launchApp({ open: "가", files: { "가.md": "가 글입니다\n", "나.md": "나 글입니다\n", "다.md": "다 글입니다\n" } });
const { page, logs } = env;
const cdp = await page.context().newCDPSession(page);
const waitFor = async (check, tries = 40) => {
  for (let i = 0; i < tries && !(await check()); i++) await sleep(100);
  return check();
};
const dialog = (name) => page.getByRole("dialog", { name, exact: true });
const visible = (name) => dialog(name).count().then((n) => n > 0);
const activeTab = () => page.getByRole("tablist", { name: "열린 글" }).getByRole("tab", { selected: true }).innerText();
const sidebarShown = () => page.locator("nav[aria-label='글 목록']").count().then((n) => n > 0);
const focusEditor = async () => {
  await page.locator(".note-prose p").first().click();
  await sleep(100);
};

// ── 에디터에 커서가 있어도 앱 단축키가 먼저 받는다 ──
await focusEditor();
await page.keyboard.press(`${MOD}+k`);
assert(await waitFor(() => visible("글 검색")), "에디터 안에서 Ctrl+K로 글 검색이 열린다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("글 검색"))), "Esc로 글 검색을 닫는다");
await focusEditor();
await page.keyboard.type("abc");
assert((await page.locator(".note-prose p").first().textContent()).includes("abc"), "단축키가 아닌 글자는 그대로 써진다");

// ── 맥에서는 ⌘만 앱 단축키다. Ctrl+K 같은 키는 글 입력 칸의 기본 동작에 남겨 둔다 ──
if (IS_MAC) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Control+k");
  await sleep(500);
  assert(!(await visible("글 검색")), "맥에서는 Ctrl+K로 글 검색이 열리지 않는다");
}

// ── 한글 자판: 글자는 'ㅏ'지만 키 자리는 K ──
await focusEditor();
const press = async (key, code, keyCode, modifiers) => {
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode, modifiers });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, modifiers });
};
await press("ㅏ", "KeyK", 75, MOD_CDP);
assert(await waitFor(() => visible("글 검색")), "한글 자판에서도 Ctrl+K(ㅏ)로 글 검색이 열린다");
await page.keyboard.press("Escape");
await waitFor(async () => !(await visible("글 검색")));

// ── 키 자리로 맞추는 단축키: Ctrl+Alt+[ 사이드바 ──
await page.keyboard.press(`${MOD}+Alt+BracketLeft`);
assert(await waitFor(async () => !(await sidebarShown())), "Ctrl+Alt+[로 사이드바를 접는다");
await page.keyboard.press(`${MOD}+Alt+BracketLeft`);
assert(await waitFor(sidebarShown), "다시 누르면 편다");

// ── 탭: Ctrl+숫자, Ctrl+Tab ──
for (const name of ["나", "다"]) {
  await page.getByRole("navigation", { name: "글 목록", exact: true }).getByText(name, { exact: true }).click();
  await sleep(200);
}
await page.keyboard.press(`${MOD}+1`);
assert(await waitFor(async () => (await activeTab())?.includes("가")), "Ctrl+1로 첫 탭");
await page.keyboard.press(`${MOD}+9`);
assert(await waitFor(async () => (await activeTab())?.includes("다")), "Ctrl+9로 마지막 탭");
await page.keyboard.press("Control+Tab");
assert(await waitFor(async () => (await activeTab())?.includes("가")), "Ctrl+Tab으로 다음 탭 (끝에서 처음으로)");
await page.keyboard.press("Control+Shift+Tab");
assert(await waitFor(async () => (await activeTab())?.includes("다")), "Ctrl+Shift+Tab으로 이전 탭");

// ── 변경 기록: Ctrl+Shift+H ──
await focusEditor();
await page.keyboard.press(`${MOD}+Shift+H`);
assert(await waitFor(() => visible("변경 기록")), "Ctrl+Shift+H로 변경 기록을 연다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("변경 기록"))), "Esc로 변경 기록을 닫는다");

// ── 겹친 창: 맨 위 창만 Esc로 닫는다 ──
await page.keyboard.press(`${MOD}+,`);
assert(await waitFor(() => visible("설정")), "Ctrl+,로 설정을 연다");
await page.keyboard.press("F1");
assert(await waitFor(() => visible("도움말")), "설정 위에 F1로 도움말을 연다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("도움말"))), "Esc는 위의 도움말만 닫는다");
assert(await visible("설정"), "아래의 설정은 남아 있다");

// 포커스가 창 밖으로 빠져도 Esc로 닫힌다
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("설정"))), "포커스가 없어도 Esc로 설정을 닫는다");

// 설정 위에 뜬 명령 팔레트의 Esc는 팔레트만 닫는다
await page.keyboard.press(`${MOD}+,`);
await waitFor(() => visible("설정"));
await page.keyboard.press(`${MOD}+k`);
assert(await waitFor(() => visible("글 검색")), "설정이 열려 있어도 Ctrl+K가 듣는다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("글 검색"))), "Esc로 팔레트를 닫는다");
assert(await visible("설정"), "팔레트의 Esc가 설정까지 닫지 않는다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("설정"))), "한 번 더 누르면 설정이 닫힌다");

// 단축키 안내는 같은 키로 열고 닫는다
await page.keyboard.press(`${MOD}+/`);
assert(await waitFor(() => visible("단축키")), "Ctrl+/로 단축키 안내를 연다");
const label = await dialog("단축키").locator("kbd").first().textContent();
assert(label === shortcutText({ mac: "⌘K", other: "Ctrl+K" }), `맥은 ⌘, 그 밖은 Ctrl+로 보인다 (${label})`);
await page.keyboard.press(`${MOD}+/`);
assert(await waitFor(async () => !(await visible("단축키"))), "다시 누르면 닫힌다");

// ── 명령 팔레트는 첫 화면부터 `>`가 들어 있다 ──
await page.evaluate(() => {
  window.__frames = [];
  const look = () => {
    const input = document.querySelector("[role='dialog'] input");
    if (input) window.__frames.push(input.value);
    window.__look = requestAnimationFrame(look);
  };
  look();
});
for (let i = 0; i < 10; i++) {
  await page.keyboard.press(`${MOD}+Shift+P`);
  await waitFor(() => visible("명령 실행"));
  await sleep(50);
  await page.keyboard.press("Escape");
  await waitFor(async () => !(await visible("명령 실행")));
}
const frames = await page.evaluate(() => (cancelAnimationFrame(window.__look), window.__frames));
const blank = frames.filter((value) => !value.startsWith(">")).length;
assert(frames.length > 0 && blank === 0, `명령 팔레트를 열 때 빈 칸이 비치지 않는다 (${blank}/${frames.length})`);

// ── 한글 조합 중의 Esc는 창을 닫지 않는다 ──
await page.keyboard.press(`${MOD}+Shift+P`);
await waitFor(() => visible("명령 실행"));
await page.keyboard.press("Escape");
await waitFor(async () => !(await visible("명령 실행")));
await page.keyboard.press(`${MOD}+,`);
await waitFor(() => visible("설정"));
await page.evaluate(() => {
  const event = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 229, isComposing: true, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
});
await sleep(200);
assert(await visible("설정"), "조합 중의 Esc로는 설정이 닫히지 않는다");
await page.keyboard.press("Escape");
assert(await waitFor(async () => !(await visible("설정"))), "조합이 끝난 Esc로는 닫힌다");

assert(logs.length === 0, `콘솔 오류·경고 없음 ${logs.join(" | ")}`);
await env.close();
