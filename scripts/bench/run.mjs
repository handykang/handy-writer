// 전후 앱을 번갈아 재는 측정기.
//   node scripts/bench/run.mjs startup|typing|scroll|memory --app 이름=경로 [--app 이름=경로] [--runs N] [--chars N] [--out 파일]
// 경로는 빌드한 저장소 폴더나 app.asar. 창은 숨긴 채 돌고, 작업 폴더와 앱 설정은 매번 새 임시 폴더를 쓴다.
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { LONG_NOTE, makeNote, SHORT_NOTE, writeWorkspace } from "./fixture.mjs";

const require = createRequire(import.meta.url);
const electronPath = require("electron");
const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { app: { type: "string", multiple: true }, runs: { type: "string", default: "5" }, chars: { type: "string", default: "50000" }, out: { type: "string" } },
});
const [kind] = positionals;
const apps = (options.app ?? [`현재=${path.resolve(import.meta.dirname, "../..")}`]).map((entry) => {
  const at = entry.indexOf("=");
  return { name: entry.slice(0, at), target: path.resolve(entry.slice(at + 1)) };
});
const runs = Number(options.runs);
const longChars = Number(options.chars);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const temporary = [];
const tempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temporary.push(dir);
  return dir;
};

function makeProfile() {
  const workspace = tempDir("hw-bench-ws-");
  const userData = tempDir("hw-bench-ud-");
  writeWorkspace(workspace, { longChars });
  fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify({ workspaceRoot: workspace, legacyDefaultsSeeded: true }));
  return { workspace, userData };
}

const launchArgs = (target, userData) => [target, "--no-sandbox", "--lang=ko-KR", `--user-data-dir=${userData}`];
const launchEnv = (extra = {}) => ({ ...process.env, HANDY_WRITER_E2E: "1", HANDY_WRITER_CLAUDE_PATH: "/usr/bin/false", ...extra });

/** 활동 모니터의 '메모리'와 같은 값(phys_footprint, MB) */
function footprint(pid) {
  const out = execFileSync("/usr/bin/footprint", ["-p", String(pid), "-f", "bytes"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return Number(/phys_footprint:\s+(\d+)/.exec(out)[1]) / 1024 / 1024;
}

const PROCESS_LABEL = { Browser: "main", Tab: "renderer", GPU: "gpu", Utility: "utility" };
function memoryOf(metrics) {
  const result = { total: 0 };
  for (const { type, pid } of metrics) {
    const label = PROCESS_LABEL[type] ?? type;
    const mb = footprint(pid);
    result[label] = (result[label] ?? 0) + mb;
    result.total += mb;
  }
  return result;
}

async function rememberNote(target, profile, note) {
  const session = await open(target, profile);
  await session.page.evaluate((name) => {
    localStorage.setItem("handy-writer:onboarded", "1");
    localStorage.setItem("handy-writer:spellcheck-online", "false");
    localStorage.setItem("handy-writer:last-note", `${name}.md`);
    localStorage.setItem("handy-writer:tabs", JSON.stringify([`${name}.md`]));
  }, note);
  // localStorage가 디스크에 내려가기를 기다린다.
  await sleep(300);
  await session.app.close();
}

async function open(target, { userData }) {
  const { _electron } = await import("playwright-core");
  const app = await _electron.launch({ executablePath: electronPath, args: launchArgs(target, userData), env: launchEnv() });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForSelector("nav[aria-label='글 목록']");
  const cdp = await page.context().newCDPSession(page);
  return { app, page, cdp };
}

async function openWithNote(target, note) {
  const profile = makeProfile();
  await rememberNote(target, profile, note);
  const session = await open(target, profile);
  await session.page.waitForFunction(() => (document.querySelector(".note-prose")?.textContent.length ?? 0) > 200);
  await sleep(2500);
  return { ...session, ...profile };
}

/** 앱을 켠 뒤 글이 보이고 글자가 들어갈 때까지 (ms) */
function startOnce(target, { userData }) {
  return new Promise((resolve, reject) => {
    const child = spawn(electronPath, ["-r", path.join(import.meta.dirname, "startup-hook.cjs"), ...launchArgs(target, userData)], {
      env: launchEnv({ BENCH_STARTED: String(Date.now()) }),
      stdio: ["ignore", "pipe", "ignore"],
    });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("시작이 30초를 넘겼어요")); }, 30_000);
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const line = /BENCH (.+)\n/.exec(out);
      if (!line) return;
      clearTimeout(timer);
      const { metrics, ...marks } = JSON.parse(line[1]);
      const memory = memoryOf(metrics);
      child.once("exit", () => resolve({ ...marks, memory: memory.total }));
      child.kill("SIGKILL");
    });
  });
}

const percentile = (list, p) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];

/** 누른 글자가 화면에 그려질 때까지의 시간을 페이지 안에서 잰다. */
async function installKeyTimer(page) {
  await page.evaluate(() => {
    window.__keys = [];
    window.__longTasks = [];
    new PerformanceObserver((list) => window.__longTasks.push(...list.getEntries().map((e) => e.duration))).observe({ entryTypes: ["longtask"] });
    window.addEventListener("keydown", () => {
      const start = performance.now();
      const channel = new MessageChannel();
      channel.port1.onmessage = () => window.__keys.push(performance.now() - start);
      requestAnimationFrame(() => channel.port2.postMessage(null));
    }, true);
  });
}

/** 지금까지 메인 스레드가 일한 시간 (ms) */
async function busyTime(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return metrics.find((metric) => metric.name === "TaskDuration").value * 1000;
}

async function typingOnce(target) {
  const { app, page, cdp } = await openWithNote(target, LONG_NOTE);
  await cdp.send("Performance.enable");
  const paragraphs = page.locator(".note-prose > p");
  await paragraphs.nth(Math.floor((await paragraphs.count()) / 2)).click();
  await sleep(500);
  await installKeyTimer(page);
  const KEYS = 80;
  const before = await busyTime(cdp);
  for (let i = 0; i < KEYS; i++) {
    await page.keyboard.press(i % 7 === 6 ? "Space" : "a");
    await sleep(60);
  }
  const work = ((await busyTime(cdp)) - before) / KEYS;
  await sleep(2500);
  const total = (await busyTime(cdp)) - before;
  const { keys, longTasks } = await page.evaluate(() => ({ keys: window.__keys, longTasks: window.__longTasks }));
  await app.close();
  return { key: percentile(keys, 0.5), keyP95: percentile(keys, 0.95), work, total, blocked: longTasks.reduce((sum, d) => sum + d, 0) };
}

async function scrollOnce(target) {
  const { app, page, cdp } = await openWithNote(target, LONG_NOTE);
  await cdp.send("Performance.enable");
  await page.locator(".note-prose > p").first().hover();
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (now) => { window.__frames.push(now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const before = await busyTime(cdp);
  for (let i = 0; i < 90; i++) {
    await page.mouse.wheel(0, 400);
    await sleep(16);
  }
  const work = (await busyTime(cdp)) - before;
  const frames = (await page.evaluate(() => window.__frames)).slice(2);
  await app.close();
  return { frame: percentile(frames, 0.5), frameP95: percentile(frames, 0.95), slow: frames.filter((f) => f > 25).length, work };
}

async function snapshot(app, cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  await sleep(1000);
  const metrics = await app.evaluate(({ app: electron }) => electron.getAppMetrics().map((m) => ({ type: m.type, pid: m.pid })));
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  const { nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  return { ...memoryOf(metrics), heap: usedSize / 1024 / 1024, nodes, listeners: jsEventListeners };
}

/** 짧은 글 → 긴 글 → 글 40개를 차례로 열고 닫기 2회 → 다시 짧은 글 */
async function memoryOnce(target) {
  const { app, page, cdp } = await openWithNote(target, SHORT_NOTE);
  const short = await snapshot(app, cdp);
  const openByName = async (name) => {
    await page.keyboard.press("Meta+k");
    await page.getByLabel("검색어").fill(name);
    // 검색 결과가 오기 전에는 최근 글이 보이므로, 찾는 글이 맨 위에 올 때까지 기다린다.
    await page.waitForFunction((title) => document.querySelector("[role=option]")?.textContent.startsWith(title), name);
    await page.keyboard.press("Enter");
    await page.waitForFunction((title) => document.querySelector(".note-prose")?.textContent.startsWith(title), name);
  };
  await openByName(LONG_NOTE);
  await sleep(2500);
  const long = await snapshot(app, cdp);
  const cycle = async () => {
    for (let i = 1; i <= 40; i++) await openByName(`글 ${String(i).padStart(4, "0")}`);
    await openByName(SHORT_NOTE);
    await sleep(1500);
    return snapshot(app, cdp);
  };
  const first = await cycle();
  const second = await cycle();
  await app.close();
  const flat = {};
  for (const [stage, values] of Object.entries({ short, long, first, second })) for (const [key, value] of Object.entries(values)) flat[`${stage}.${key}`] = value;
  return flat;
}

function summarize(samples) {
  const keys = [...new Set(samples.flatMap((sample) => Object.keys(sample)))];
  return Object.fromEntries(
    keys.map((key) => {
      const list = samples.map((sample) => sample[key]).filter((value) => typeof value === "number").sort((a, b) => a - b);
      const round = (value) => Math.round(value * 10) / 10;
      const middle = list.length % 2 ? list[(list.length - 1) / 2] : (list[list.length / 2 - 1] + list[list.length / 2]) / 2;
      return [key, { median: round(middle), min: round(list[0]), max: round(list.at(-1)), n: list.length }];
    }),
  );
}

const once = { typing: typingOnce, scroll: scrollOnce, memory: memoryOnce }[kind];
if (!once && kind !== "startup") throw new Error("startup, typing, scroll, memory 중 하나를 고르세요.");

const samples = Object.fromEntries(apps.map(({ name }) => [name, []]));
const loadBefore = os.loadavg()[0];
if (kind === "startup") {
  const profiles = new Map();
  for (const { name, target } of apps) {
    const profile = makeProfile();
    await rememberNote(target, profile, SHORT_NOTE);
    await startOnce(target, profile); // 디스크 캐시를 채우는 첫 실행은 버린다.
    profiles.set(name, profile);
  }
  for (let run = 0; run < runs; run++) {
    for (const { name, target } of run % 2 ? [...apps].reverse() : apps) {
      const profile = profiles.get(name);
      fs.writeFileSync(path.join(profile.workspace, `${SHORT_NOTE}.md`), makeNote(SHORT_NOTE, 1500, 7));
      samples[name].push(await startOnce(target, profile));
    }
  }
} else {
  for (let run = 0; run < runs; run++) for (const { name, target } of run % 2 ? [...apps].reverse() : apps) samples[name].push(await once(target));
}
for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });

const report = { kind, runs, longChars, load: [loadBefore, os.loadavg()[0]].map((v) => Math.round(v * 10) / 10), at: new Date().toISOString(), results: Object.fromEntries(Object.entries(samples).map(([name, list]) => [name, summarize(list)])) };
for (const [name, result] of Object.entries(report.results)) {
  console.log(`\n[${kind}] ${name} (load ${report.load.join(" → ")})`);
  for (const [key, { median, min, max, n }] of Object.entries(result)) console.log(`  ${key.padEnd(18)} ${String(median).padStart(9)}  (${min}–${max}, ${n}회)`);
}
if (options.out) fs.writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
