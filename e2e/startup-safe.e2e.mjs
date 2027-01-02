// 작업 폴더가 사라졌거나 설정 파일이 깨졌어도 창이 뜨고, 무엇을 해야 하는지 알려 주는지 확인한다.
// 먼저 `pnpm build`가 필요하다.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { _electron } from "playwright-core";

import { createReporter, e2eLaunchEnv, ROOT } from "./helpers.mjs";

const { assert } = createReporter();
const executablePath = createRequire(import.meta.url)("electron");

async function start(config) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "hw-ud-"));
  const configFile = path.join(userData, "config.json");
  fs.writeFileSync(configFile, typeof config === "function" ? config(userData) : config);
  const app = await _electron.launch({ executablePath, args: [ROOT, "--no-sandbox", "--lang=ko-KR", `--user-data-dir=${userData}`], env: e2eLaunchEnv() });
  const page = await app.firstWindow({ timeout: 10_000 }).catch(() => null);
  return { page, userData, configFile, close: () => app.process().kill("SIGKILL") };
}

const moved = await start((userData) => JSON.stringify({ workspaceRoot: path.join(userData, "옮긴 폴더"), legacyDefaultsSeeded: true }));
assert(moved.page !== null, "작업 폴더가 없어도 창이 뜬다");
if (moved.page) {
  const notice = moved.page.getByRole("alert");
  await notice.waitFor({ timeout: 5000 }).catch(() => {});
  assert((await notice.innerText().catch(() => "")).includes("옮긴 폴더"), "찾지 못한 폴더의 경로를 보여 준다");
  assert(await moved.page.getByRole("button", { name: "작업 폴더 선택" }).isVisible(), "작업 폴더를 다시 고를 수 있다");
  assert(fs.readFileSync(moved.configFile, "utf8").includes("옮긴 폴더"), "설정은 지우지 않아서 폴더가 돌아오면 그대로 열린다");
}
moved.close();

const broken = await start('{"workspaceRoot": "/tm');
assert(broken.page !== null, "설정 파일이 깨져도 창이 뜬다");
if (broken.page) {
  await broken.page.getByRole("button", { name: "작업 폴더 선택" }).waitFor({ timeout: 5000 });
  assert((await broken.page.getByRole("alert").count()) === 0, "처음 실행과 같은 화면이 나온다");
}
broken.close();
