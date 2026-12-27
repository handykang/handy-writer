// E2E 기본 숨김 창이 macOS에서 창을 띄우거나 포커스·Dock을 뺏지 않으면서
// 마우스 호버·클릭·스크린샷이 정상 동작하는지 확인한다.
// 먼저 `pnpm build`가 필요하다. 리눅스에서는 `xvfb-run -a pnpm test:e2e:headless-window`
import { createReporter, IS_MAC, launchApp, sleep } from "./helpers.mjs";

const { assert } = createReporter();
const body = Array.from({ length: 4 }, (_, i) => `${i + 1}번째 문단입니다.`).join("\n\n");
const env = await launchApp({
  open: "숨김창",
  env: { HANDY_WRITER_E2E_SHOW: "" },
  files: { "숨김창.md": `# 첫 제목\n\n${body}\n\n# 둘째 제목\n\n${body}\n` },
});
const { app, page, logs } = env;

await sleep(300);
const initial = await app.evaluate(({ app, BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  return {
    dockVisible: typeof app.dock?.isVisible === "function" ? app.dock.isVisible() : null,
    isVisible: win.isVisible(),
    isFocused: win.isFocused(),
    isFocusable: win.isFocusable(),
  };
});

assert(initial.isVisible === false, "E2E 기본 실행에서는 창이 화면에 보이지 않는다");
assert(initial.isFocused === false && initial.isFocusable === false, "E2E 기본 실행에서는 창이 포커스를 뺏지 않는다");
if (IS_MAC) {
  assert(initial.dockVisible === false, "macOS E2E 기본 실행에서는 Dock 아이콘을 숨긴다");
}

// 숨김 상태에서도 호버·클릭·스크린샷이 정상 동작한다.
const outline = page.getByRole("navigation", { name: "목차" });
const full = outline.getByRole("button", { name: "둘째 제목" });
const box = await outline.boundingBox();
assert(box !== null, "숨김 창에서도 요소의 위치와 크기를 읽을 수 있다");
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
await sleep(350);
assert(await full.isVisible(), "숨김 창에서도 마우스 호버로 목차가 펼쳐진다");

await page.locator(".note-prose p").first().click();
await page.keyboard.type(" 확인");
assert((await page.locator(".note-prose p").first().innerText()).includes("확인"), "숨김 창에서도 클릭과 키 입력이 동작한다");

const png = await page.screenshot();
assert(png.length > 1000 && png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a", `숨김 창에서도 PNG 스크린샷이 찍힌다 (${png.length} bytes)`);

const after = await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  return { isVisible: win.isVisible(), isFocused: win.isFocused() };
});
assert(after.isVisible === false && after.isFocused === false, "호버·클릭·스크린샷 뒤에도 창이 뜨거나 포커스를 뺏지 않는다");
assert(logs.length === 0, `콘솔 오류/경고 없음 ${logs.join(" | ")}`);

await env.close();
