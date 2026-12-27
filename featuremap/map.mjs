// 화면 지도를 만들고 다시 찍는다. featuremap 은 npm 에 없어서 아래 커밋을 받아 빌드해 쓴다.
//   node featuremap/map.mjs build              site/public/featuremap 에 정적 파일 만들기
//   node featuremap/map.mjs capture [--card 이름]   화면 다시 찍기 (먼저 pnpm build)
//   node featuremap/map.mjs record             흐름 재생 다시 녹화하기 (먼저 pnpm build)
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FEATUREMAP_COMMIT = "06b8bf2be7cab20b57086b058bdc08b1cccc5ad3";
const FEATUREMAP_REPOSITORY = "https://github.com/handykang/featuremap.git";

const MAP = import.meta.dirname;
const SITE = path.resolve(MAP, "../site/public");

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

const cardsByFlow = () =>
  fs
    .readdirSync(path.join(MAP, "flows"))
    .map((file) => JSON.parse(fs.readFileSync(path.join(MAP, "flows", file), "utf8")).cards.map(({ id }) => id));

const [command, ...options] = process.argv.slice(2);
const cli = installFeaturemap();
const featuremap = (...args) => execFileSync(process.execPath, [cli, ...args], { stdio: "inherit" });

if (command === "build") {
  const reader = ["--reader", "--home", "/", "--theme", "light", "--logo", path.join(SITE, "favicon.svg"), "--base", "/featuremap/"];
  featuremap("build", MAP, "--out", path.join(SITE, "featuremap"), "--title", "Handy Writer 화면 지도", ...reader, ...options);
  // 읽기 모드는 파비콘을 넣지 않는다.
  const page = path.join(SITE, "featuremap/index.html");
  fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace("</title>", '</title>\n    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />'));
} else if (command === "capture" || command === "record") {
  const { serveApp } = await import("./serve-app.mjs");
  /** 앱 하나를 띄워 `turns` 를 차례로 돌린다. 모두 성공하면 true */
  const runInApp = async (turns) => {
    const app = await serveApp();
    const run = (args) =>
      new Promise((resolve, reject) => {
        spawn(process.execPath, [cli, command, MAP, "--base-url", app.url, ...args], { stdio: "inherit" }).on("exit", resolve).on("error", reject);
      });
    let ok = true;
    try {
      for (const args of turns) ok = (await run(args)) === 0 && ok;
    } finally {
      await app.close();
    }
    return ok;
  };
  // capture 는 여러 카드를 동시에 여는데 앱의 작업 폴더는 하나라 글이 섞인다.
  // 흐름마다 앱을 따로 띄우고, 한 흐름 안에서는 한 장씩 찍는다.
  const turnsByApp = command === "capture" && options.length === 0 ? cardsByFlow().map((ids) => ids.map((id) => ["--card", id])) : [[options]];
  const results = await Promise.all(turnsByApp.map(runInApp));
  if (results.includes(false)) process.exitCode = 1;
} else {
  console.error("사용법: node featuremap/map.mjs build | capture | record");
  process.exitCode = 1;
}
