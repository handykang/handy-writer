// 화면 지도를 만들고 다시 찍는다. featuremap 은 npm 에 없어서 아래 커밋을 받아 빌드해 쓴다.
//   node featuremap/map.mjs build              site/public/featuremap 에 정적 파일 만들기
//   node featuremap/map.mjs capture [--affected | --card 이름]   화면 다시 찍기 (먼저 pnpm build)
//   node featuremap/map.mjs record             흐름 재생 다시 녹화하기 (먼저 pnpm build)
//   node featuremap/map.mjs affected           이 브랜치가 바꾼 화면 찾기
//   node featuremap/map.mjs pr-table           바뀐 화면의 전후 표 만들기
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FEATUREMAP_COMMIT = "146fb05d1c9b8d46e03acd06c3afa09844b8376c";
const FEATUREMAP_REPOSITORY = "https://github.com/handykang/featuremap.git";

const MAP = import.meta.dirname;
const SITE = path.resolve(MAP, "../site/public");
// 소개 사이트(site/public/index.html)의 내려받기 단추와 같은 주소, 같은 색
const DOWNLOAD_URL = "https://github.com/handykang/handy-writer/releases/latest";
const ACCENT = "#4450e0";

function installFeaturemap() {
  const folder = path.join(os.homedir(), ".cache/handy-writer/featuremap", FEATUREMAP_COMMIT);
  const cli = path.join(folder, "packages/cli/dist/bin.js");
  const installed = path.join(folder, ".installed");
  if (fs.existsSync(installed)) return cli;
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const run = (command, ...args) => execFileSync(command, args, { cwd: folder, stdio: ["ignore", "ignore", "inherit"] });
  run("git", "init", "-q");
  run("git", "fetch", "-q", "--depth=1", FEATUREMAP_REPOSITORY, FEATUREMAP_COMMIT);
  run("git", "checkout", "-q", "FETCH_HEAD");
  run("corepack", "pnpm", "install", "--frozen-lockfile");
  run("corepack", "pnpm", "build");
  fs.writeFileSync(installed, "");
  return cli;
}

const flowIds = () =>
  fs.readdirSync(path.join(MAP, "flows")).map((file) => JSON.parse(fs.readFileSync(path.join(MAP, "flows", file), "utf8")).id);

const [command, ...options] = process.argv.slice(2);
const cli = installFeaturemap();
const featuremap = (...args) => execFileSync(process.execPath, [cli, ...args], { stdio: "inherit" });

if (command === "build") {
  const reader = ["--reader", "--home", "/", "--theme", "light", "--logo", path.join(SITE, "favicon.svg"), "--accent", ACCENT];
  const place = ["--out", path.join(SITE, "featuremap"), "--base", "/featuremap/", "--title", "Handy Writer 화면 지도"];
  featuremap("build", MAP, ...place, ...reader, "--button", `내려받기=${DOWNLOAD_URL}`, ...options);
} else if (command === "capture" || command === "record") {
  const { serveApp } = await import("./serve-app.mjs");
  const runInApp = async (args) => {
    const app = await serveApp();
    try {
      return await new Promise((resolve, reject) => {
        spawn(process.execPath, [cli, command, MAP, "--base-url", app.url, ...args], { stdio: "inherit" }).on("exit", resolve).on("error", reject);
      });
    } finally {
      await app.close();
    }
  };
  // 앱 하나에는 작업 폴더가 하나라 한 장씩 찍는다(featuremap.capture.mjs 의 concurrency).
  // 모두 찍을 때는 흐름마다 앱을 따로 띄워 나란히 찍는다.
  const argsByApp = command === "capture" && options.length === 0 ? flowIds().map((id) => ["--flow", id]) : [options];
  const exitCodes = await Promise.all(argsByApp.map(runInApp));
  if (exitCodes.some((code) => code !== 0)) process.exitCode = 1;
} else if (command === "affected" || command === "pr-table") {
  featuremap(command, MAP, ...options);
} else {
  console.error("사용법: node featuremap/map.mjs build | capture | record | affected | pr-table");
  process.exitCode = 1;
}
