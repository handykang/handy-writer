// 설치된 이전 버전 앱이 새 버전으로 스스로 바뀌는지 가짜 GitHub 서버로 확인한다. 바깥 서버에는 아무것도 묻지 않는다.
//   node scripts/bench/update-check.mjs --old <이전 .app> --dist <새 버전 dist 폴더 (latest-mac.yml과 zip)> [--leftover]
// --leftover: 지난번에 받아만 두고 설치하지 못한 앱이 남아 있는 상태에서 시작한다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { _electron } from "playwright-core";

const { old, dist, leftover } = parseArgs({ options: { old: { type: "string" }, dist: { type: "string" }, leftover: { type: "boolean" } } }).values;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "hw-update-"));
const app = path.join(work, "Applications", path.basename(old));
const userData = path.join(work, "user-data");
const workspace = path.join(work, "글");
const NOTE = "---\r\ntags: [여행]\r\n---\r\n# 옛 글\r\n\r\n이전 버전에서 쓴 글.\r\n";
const SETTINGS = { "handy-writer:theme": "dark", "handy-writer:editor-font-size": "19", "handy-writer:daily-goal": "1200", "handy-writer:sidebar-width": "300", "handy-writer:onboarded": "1" };

const check = (condition, message) => {
  console.log(condition ? "ok  :" : "FAIL:", message);
  if (!condition) process.exitCode = 1;
};
const versionOf = (bundle) => execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString", path.join(bundle, "Contents/Info.plist")], { encoding: "utf8" }).trim();

fs.mkdirSync(path.dirname(app), { recursive: true });
fs.mkdirSync(userData);
fs.mkdirSync(workspace);
fs.writeFileSync(path.join(workspace, "옛 글.md"), NOTE);
fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify({ workspaceRoot: workspace, legacyDefaultsSeeded: true }));
execFileSync("ditto", [old, app]);

// 앱은 맥의 공용 임시 폴더 안 handy-writer-update에 새 버전을 받는다(TMPDIR로 바꿀 수 없다).
// 그대로 두면 이 맥에 설치해 쓰는 앱이 받아 둔 업데이트를 지우므로, 시험용 사본은 같은 길이의 다른 폴더 이름을 쓰게 바꾼다.
const UPDATE_DIR = "handy-writer-update";
const testDir = `hw-update-test-${String(process.pid).padStart(4, "0").slice(-4)}`;
const asar = path.join(app, "Contents/Resources/app.asar");
const packed = fs.readFileSync(asar);
const at = packed.indexOf(UPDATE_DIR);
if (testDir.length !== UPDATE_DIR.length || at < 0 || packed.indexOf(UPDATE_DIR, at + 1) >= 0) throw new Error("시험용 앱의 업데이트 폴더를 바꾸지 못했습니다.");
packed.write(testDir, at);
fs.writeFileSync(asar, packed);
execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "ignore" });
const updateDir = path.join(os.tmpdir(), testDir);
fs.rmSync(updateDir, { recursive: true, force: true });
if (leftover) {
  fs.mkdirSync(path.join(updateDir, "app/Handy Writer.app/Contents/Resources"), { recursive: true });
  fs.copyFileSync(asar, path.join(updateDir, "app/Handy Writer.app/Contents/Resources/app.asar"));
}

const next = /^version: (.+)$/m.exec(fs.readFileSync(path.join(dist, "latest-mac.yml"), "utf8"))[1];
const before = versionOf(app);
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=github.com", "-keyout", path.join(work, "key.pem"), "-out", path.join(work, "cert.pem")], { stdio: "ignore" });
const asked = [];
const server = https.createServer({ key: fs.readFileSync(path.join(work, "key.pem")), cert: fs.readFileSync(path.join(work, "cert.pem")) }, (request, response) => {
  const url = decodeURIComponent(request.url);
  asked.push(url);
  if (url.endsWith("/releases.atom")) return response.end(`<?xml version="1.0"?><feed><entry><link href="https://github.com/x/y/releases/tag/v${next}"/><title>${next}</title><content>-</content></entry></feed>`);
  if (url.endsWith("/releases/latest")) return response.end(JSON.stringify({ tag_name: `v${next}` }));
  // latest-mac.yml은 파일 이름의 빈칸을 -로 적는다.
  const wanted = path.basename(url);
  const file = fs.readdirSync(dist).find((name) => name.replaceAll(" ", "-") === wanted);
  if (!file) return response.writeHead(404).end();
  response.writeHead(200, { "content-length": fs.statSync(path.join(dist, file)).size });
  fs.createReadStream(path.join(dist, file)).pipe(response);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const launch = async () => {
  const electronApp = await _electron.launch({
    executablePath: path.join(app, "Contents/MacOS", path.basename(app, ".app")),
    args: [`--user-data-dir=${userData}`, "--lang=ko-KR", "--ignore-certificate-errors", `--host-resolver-rules=MAP github.com 127.0.0.1:${server.address().port}, MAP * 127.0.0.1:1`],
    env: { ...process.env, HANDY_WRITER_E2E: "1" },
  });
  const page = await electronApp.firstWindow();
  await page.waitForSelector("nav[aria-label='글 목록']");
  return { electronApp, page };
};

try {
  const first = await launch();
  await first.page.evaluate((settings) => Object.entries(settings).forEach(([key, value]) => localStorage.setItem(key, value)), SETTINGS);
  const deadline = Date.now() + 90_000;
  let state = await first.page.evaluate(() => window.api.update.check());
  while (!["ready", "error", "none", "unsupported"].includes(state.status) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    state = await first.page.evaluate(() => window.api.update.getState());
  }
  check(fs.existsSync(updateDir), "시험용 폴더에만 받는다");
  check(state.status === "ready" && state.version === next, `${before}이 ${next}을 찾아 받았다 (${JSON.stringify(state)})`);
  await first.electronApp.close();
  // 이전 버전은 글을 열기만 해도 파일을 바꾸기도 했으므로, 새 버전은 이전 버전이 남긴 내용과 견준다.
  const left = fs.readFileSync(path.join(workspace, "옛 글.md"), "utf8");
  if (left !== NOTE) console.log("알림:", `${before}이 글 파일을 바꿔 두었다`);
  while (versionOf(app) !== next && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 500)).catch(() => {});
  check(versionOf(app) === next, `앱을 끄면 ${next}으로 바뀐다 (지금 ${versionOf(app)})`);
  // 바꿔 끼우기가 완전히 끝나기를 기다린다.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  execFileSync("codesign", ["--verify", "--deep", "--strict", app]);

  const second = await launch();
  check((await second.electronApp.evaluate(({ app: electron }) => electron.getVersion())) === next, "새 버전이 열린다");
  const kept = await second.page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])), Object.keys(SETTINGS));
  check(JSON.stringify(kept) === JSON.stringify(SETTINGS), `이전 버전의 설정이 그대로다 (${JSON.stringify(kept)})`);
  await second.page.locator("nav[aria-label='글 목록']").getByText("옛 글").first().click();
  await second.page.waitForSelector(".note-prose");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  check((await second.page.locator(".note-prose").innerText()).includes("이전 버전에서 쓴 글"), "이전 버전에서 쓴 글이 열린다");
  check(fs.readFileSync(path.join(workspace, "옛 글.md"), "utf8") === left, "새 버전은 열기만 하면 파일을 바꾸지 않는다");
  await second.electronApp.close();
  console.log("서버가 받은 요청:", [...new Set(asked)].join(" "));
} finally {
  server.close();
  server.closeAllConnections();
  fs.rmSync(updateDir, { recursive: true, force: true });
  fs.rmSync(work, { recursive: true, force: true });
}
