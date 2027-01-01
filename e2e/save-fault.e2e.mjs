// 쓰는 도중에 앱이 강제로 꺼지거나 디스크가 가득 차도 글이 깨지지 않는지 확인한다.
// 먼저 `pnpm build`가 필요하다. 디스크가 가득 찬 경우는 작은 디스크 이미지를 만들 수 있는 맥에서만 본다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createReporter, DOC_END, IS_MAC, launchApp, sleep } from "./helpers.mjs";

const { assert, ok } = createReporter();
const BODY = Array.from({ length: 1500 }, (_, i) => `${i}번째 문단입니다. 저장하다가 꺼져도 앞뒤 문단이 모두 남아 있어야 해요.`).join("\n\n");
const NOTE = `# 긴 글\n\n${BODY}\n`;
const typeAtEnd = async (page, text) => {
  await page.locator(".note-prose").focus();
  await page.keyboard.press(DOC_END);
  // 맥이 바쁘면 커서가 옮겨지기 전에 글자가 들어가므로, 끝에 간 것을 보고 입력한다.
  await page.waitForFunction(() => document.querySelector(".note-prose > p:last-of-type")?.contains(getSelection()?.anchorNode));
  await sleep(100);
  await page.keyboard.type(text);
};

/** 저장이 끝날 때까지: 저장 중으로 바뀌었다가 저장됨이 된다. 입력하기 전에 부른다. */
const watchSaved = (page) =>
  page.evaluate(() => {
    const status = document.querySelector("footer [role='status']");
    let saving = false;
    window.__saved = new Promise((resolve) => {
      new MutationObserver(() => {
        if (status.textContent !== "저장됨") saving = true;
        else if (saving) resolve();
      }).observe(status, { childList: true, characterData: true, subtree: true });
    });
  });

/** 원래 글과 처음 달라지는 곳 */
function difference(saved) {
  let at = 0;
  while (at < NOTE.length && saved[at] === NOTE[at]) at++;
  return `${NOTE.length}자 → ${saved.length}자, ${at}번째부터 다름: ${JSON.stringify(saved.slice(Math.max(0, at - 10), at + 30))}`;
}

// ── 1. 쓰기가 시작된 순간부터 조금씩 비껴가며 강제로 끈다 ──
await Promise.all(
  [0, 1, 2, 4, 8, 16].map(async (delay) => {
    const { app, page, ws } = await launchApp({ open: "긴 글", files: { "긴 글.md": NOTE } });
    const kill = () => app.process().kill("SIGKILL");
    const writing = new Promise((resolve) => {
      const poll = setInterval(() => {
        if (!fs.readdirSync(ws).some((name) => name.endsWith(".tmp")) && fs.statSync(path.join(ws, "긴 글.md")).size === Buffer.byteLength(NOTE)) return;
        clearInterval(poll);
        resolve();
      }, 0);
    });
    await typeAtEnd(page, " 끝");
    await writing;
    if (delay) await sleep(delay);
    kill();
    await sleep(300);
    const saved = fs.readFileSync(path.join(ws, "긴 글.md"), "utf8");
    const edited = NOTE.replace(/\n$/, " 끝\n");
    assert(saved === NOTE || saved === edited, `쓰기 시작하고 ${delay}ms 뒤에 강제로 꺼도 글은 고치기 전이거나 고친 뒤 그대로다 (${saved === edited ? "고친 뒤" : saved === NOTE ? "고치기 전" : difference(saved)})`);
  }),
);

// ── 2. 저장됨으로 바뀌면 강제로 꺼도 남는다 ──
{
  const { app, page, ws } = await launchApp({ open: "긴 글", files: { "긴 글.md": NOTE } });
  await watchSaved(page);
  await typeAtEnd(page, " 남을 글");
  await page.evaluate(() => window.__saved);
  app.process().kill("SIGKILL");
  assert(fs.readFileSync(path.join(ws, "긴 글.md"), "utf8").endsWith(" 남을 글\n"), "저장됨으로 바뀐 글은 강제로 꺼도 파일에 있다");
}

// ── 3. 디스크가 가득 차면 원래 글을 지키고, 자리가 나면 이어서 저장한다 ──
if (IS_MAC) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hw-disk-"));
  const image = path.join(dir, "small.dmg");
  const mount = path.join(dir, "mount");
  execFileSync("hdiutil", ["create", "-size", "6m", "-fs", "HFS+", "-volname", "hw-small", image], { stdio: "ignore" });
  execFileSync("hdiutil", ["attach", image, "-nobrowse", "-mountpoint", mount], { stdio: "ignore" });
  try {
    // HFS+는 한글 이름을 자모로 풀어 적어서 영문 이름을 쓴다.
    const note = path.join(mount, "disk.md");
    const filler = path.join(mount, ".filler");
    fs.writeFileSync(note, NOTE);
    const { app, page } = await launchApp({
      open: "disk",
      setup: (_ws, ud) => fs.writeFileSync(path.join(ud, "config.json"), JSON.stringify({ workspaceRoot: mount, legacyDefaultsSeeded: true })),
    });
    const status = page.locator("footer [role='status']").first();
    fill(filler);
    await typeAtEnd(page, " 가득 찬 뒤");
    await page.waitForFunction(() => document.querySelector("footer [role='status']")?.textContent.includes("저장 실패"), null, { timeout: 8000 }).catch(() => {});
    assert((await status.innerText()).includes("저장 실패"), `디스크가 가득 차면 저장 실패를 알린다 (${await status.innerText()})`);
    assert(fs.readFileSync(note, "utf8") === NOTE, "원래 글은 그대로다");
    assert(!fs.readdirSync(mount).some((name) => name.endsWith(".tmp")), "쓰다 만 임시 파일을 남기지 않는다");
    fs.rmSync(filler);
    await page.waitForFunction(() => document.querySelector("footer [role='status']")?.textContent === "저장됨", null, { timeout: 12_000 }).catch(() => {});
    assert(fs.readFileSync(note, "utf8").endsWith(" 가득 찬 뒤\n"), "자리가 나면 저절로 다시 저장한다");
    app.process().kill("SIGKILL");
    await sleep(300);
  } finally {
    execFileSync("hdiutil", ["detach", mount, "-force"], { stdio: "ignore" });
    fs.rmSync(dir, { recursive: true, force: true });
  }
} else ok("디스크가 가득 찬 경우는 맥에서만 확인한다");

/** 남은 자리를 1바이트까지 채운다. */
function fill(file) {
  const handle = fs.openSync(file, "w");
  for (let size = 1 << 20; size >= 1; size = Math.floor(size / 2)) {
    try {
      for (;;) if (fs.writeSync(handle, Buffer.alloc(size)) < size) break;
    } catch (error) {
      if (error.code !== "ENOSPC") throw error;
    }
  }
  fs.closeSync(handle);
}
