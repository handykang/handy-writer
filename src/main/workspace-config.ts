import { app } from "electron";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import type { WorkspaceInfo } from "../shared/types";
import { writeFileAtomic } from "./atomic-write";

interface Config {
  workspaceRoot: string | null;
  /** 예전 기본 템플릿·퇴고 기준을 작업 폴더 파일로 옮겼는지. 처음부터 새로 쓰는 사람은 옮길 것이 없어 true로 시작한다. */
  legacyDefaultsSeeded?: boolean;
}

const configPath = () => join(app.getPath("userData"), "config.json");

async function readConfig(): Promise<Config | null> {
  try {
    return JSON.parse(await readFile(configPath(), "utf8")) as Config;
  } catch {
    return null;
  }
}

const writeConfig = (config: Config) => writeFileAtomic(configPath(), JSON.stringify(config, null, 2));

/**
 * 지난번에 고른 작업 폴더. 폴더를 옮겼거나 외장 디스크가 빠져 있으면 root 대신 missing으로 알린다.
 * 설정은 지우지 않으므로 폴더가 돌아오면 다음에 그대로 열린다.
 */
export async function loadWorkspaceRoot(): Promise<WorkspaceInfo> {
  const saved = (await readConfig())?.workspaceRoot ?? null;
  if (saved === null) return { root: null };
  const found = await stat(saved).then((info) => info.isDirectory(), () => false);
  return found ? { root: saved } : { root: null, missing: saved };
}

export async function saveWorkspaceRoot(workspaceRoot: string | null) {
  const current = await readConfig();
  await writeConfig({ workspaceRoot, legacyDefaultsSeeded: current ? current.legacyDefaultsSeeded : true });
}

/** 업데이트 전부터 쓰던 설치에서 한 번만 `true`를 돌려준다. */
export async function takeLegacyDefaultsSeed(): Promise<boolean> {
  const config = await readConfig();
  if (!config?.workspaceRoot || config.legacyDefaultsSeeded !== undefined) return false;
  await writeConfig({ ...config, legacyDefaultsSeeded: true });
  return true;
}
