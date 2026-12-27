// Handy Writer 화면을 보통 브라우저에서 열 수 있게 띄운다. featuremap capture·record 는 웹 주소만 찍을 수 있어서다.
// 화면은 `pnpm build` 결과 그대로이고, `window.api` 호출은 창을 숨긴 진짜 앱(Electron)이 처리한다.
// 글은 scripts/demo-content.mjs 의 견본뿐이고 매번 새 임시 폴더에 만든다.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { _electron as electron } from "playwright-core";

import { e2eLaunchEnv } from "../e2e/helpers.mjs";
import { FILES, HYEOPJAE, MANUSCRIPTS } from "../scripts/demo-content.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const RENDERER = path.join(ROOT, "out/renderer");
const POLL_MS = 900;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".mp3": "audio/mpeg" };

/** 견본 글과 git 기록이 든 작업 폴더를 만든다. `reset` 은 찍는 동안 바뀐 글을 처음으로 돌린다. */
function createWorkspace(home) {
  const workspace = path.join(home, "내 글");
  const remote = path.join(home, "remote.git");
  const git = (args, date) =>
    execFileSync("git", ["-c", "user.name=한결", "-c", "user.email=hangyeol@example.com", ...args], {
      cwd: workspace,
      env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
      stdio: "ignore",
    });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(workspace, file)), { recursive: true });
    fs.writeFileSync(path.join(workspace, file), text);
  };

  fs.mkdirSync(path.join(workspace, "attachments"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts/demo/hyeopjae.png"), path.join(workspace, "attachments/협재.png"));
  for (const [file, text] of Object.entries(FILES)) write(file, text);
  write(".handy-writer/manuscripts.json", `${JSON.stringify(MANUSCRIPTS, null, 2)}\n`);
  git(["init", "-q", "-b", "main"]);
  git(["init", "-q", "--bare", "-b", "main", remote]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "제주 여행기 원고 시작"], "2026-10-10T20:00:00");
  for (const version of HYEOPJAE.versions) {
    write(HYEOPJAE.path, version.text);
    git(["add", "-A"]);
    git(["commit", "-q", "-m", version.message], version.date);
  }
  git(["remote", "add", "origin", remote]);
  git(["push", "-q", "-u", "origin", "main"]);
  git(["tag", "sample"]);

  const reset = () => {
    git(["reset", "-q", "--hard", "sample"]);
    git(["clean", "-fdq"]);
    git(["push", "-q", "-f", "origin", "main"]);
  };
  return { workspace, reset };
}

/** 브라우저 쪽 `window.api`. 호출은 서버로 보내고, 앱이 보내는 이벤트는 짧은 간격으로 받아 온다. */
function installApi({ methods, platform, pollMs }) {
  const listeners = new Map();
  const call = async (name, args) => {
    const response = await fetch("/__api", { method: "POST", body: JSON.stringify({ name, args }) });
    const { value, error } = await response.json();
    if (error) throw new Error(error);
    return value;
  };
  const subscribe = (name) => (listener) => {
    const group = listeners.get(name) ?? new Set();
    listeners.set(name, group.add(listener));
    return () => group.delete(listener);
  };
  const api = { platform };
  for (const name of methods) {
    const keys = name.split(".");
    const method = keys.pop();
    const target = keys.reduce((parent, key) => (parent[key] ??= {}), api);
    target[method] = /^on[A-Z]/.test(method) ? subscribe(name) : (...args) => call(name, args);
  }
  window.api = api;

  let next = -1;
  setInterval(async () => {
    const response = await fetch(`/__events?from=${next}`).catch(() => null);
    if (!response) return;
    const batch = await response.json();
    next = batch.next;
    for (const { name, value } of batch.events) for (const listener of listeners.get(name) ?? []) listener(value);
  }, pollMs);
}

const readBody = async (request) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
};

/** 앱을 창 없이 띄우고 주소를 돌려준다. 다 쓰면 `close()` */
export async function serveApp({ port = 0 } = {}) {
  if (!fs.existsSync(path.join(RENDERER, "index.html"))) throw new Error("먼저 `pnpm build` 를 실행하세요.");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "handy-writer-map-"));
  const { workspace, reset } = createWorkspace(home);
  const userData = path.join(home, "user-data");
  fs.mkdirSync(userData);
  fs.writeFileSync(path.join(userData, "config.json"), JSON.stringify({ workspaceRoot: workspace, legacyDefaultsSeeded: true }));

  const events = [];
  let host;
  let indexHtml;

  const callApp = ({ name, args }) =>
    host.evaluate(
      async ([path, values]) => {
        const keys = path.split(".");
        const method = keys.pop();
        return keys.reduce((parent, key) => parent[key], window.api)[method](...values);
      },
      [name, args],
    );

  async function respond(request, response) {
    const url = new URL(request.url, "http://localhost");
    const send = (body, type, status = 200) => {
      response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      response.end(body);
    };
    const json = (value) => send(JSON.stringify(value), "application/json");

    if (url.pathname === "/__host") return send("<!doctype html><title>host</title>", "text/html");
    if (url.pathname === "/__reset") {
      reset();
      return json({ ok: true });
    }
    if (url.pathname === "/__events") {
      const from = Number(url.searchParams.get("from"));
      return json({ next: events.length, events: from < 0 ? [] : events.slice(from) });
    }
    if (url.pathname === "/__api") {
      const apiCall = JSON.parse(await readBody(request));
      return json(await callApp(apiCall).then((value) => ({ value }), (error) => ({ error: error.message.split("\n")[0] })));
    }
    if (url.pathname.startsWith("/__asset/")) {
      const file = path.join(workspace, decodeURIComponent(url.pathname.slice("/__asset/".length)));
      if (!file.startsWith(workspace + path.sep) || !fs.existsSync(file)) return send("", "text/plain", 404);
      return send(fs.readFileSync(file), TYPES[path.extname(file)] ?? "application/octet-stream");
    }
    if (url.pathname === "/") return send(indexHtml, "text/html; charset=utf-8");
    const file = path.join(RENDERER, path.normalize(url.pathname));
    if (!file.startsWith(RENDERER + path.sep) || !fs.existsSync(file)) return send("", "text/plain", 404);
    const type = TYPES[path.extname(file)] ?? "application/octet-stream";
    // 첨부는 앱 전용 주소(handy-asset://)라 보통 브라우저가 열지 못한다. 이 서버의 주소로 바꾼다.
    if (type === "text/javascript") return send(fs.readFileSync(file, "utf8").replaceAll("${ASSET_SCHEME}://vault/", "/__asset/"), type);
    return send(fs.readFileSync(file), type);
  }

  const server = http.createServer((request, response) => {
    respond(request, response).catch((error) => {
      response.writeHead(500);
      response.end(String(error));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  let app;
  const close = async () => {
    const child = app?.process();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    server.close();
    server.closeAllConnections();
    // 앱의 하위 프로세스가 마지막 파일을 쓰는 중이면 잠시 뒤 다시 지운다.
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };

  try {
    app = await electron.launch({
      executablePath: createRequire(import.meta.url)("electron"),
      args: [ROOT, "--lang=ko-KR", `--user-data-dir=${userData}`],
      env: e2eLaunchEnv({ ELECTRON_RENDERER_URL: `${url}/__host`, HANDY_WRITER_CLAUDE_PATH: path.join(ROOT, "e2e/fake-claude.mjs") }),
    });
    host = await app.firstWindow();
    await host.waitForFunction(() => window.api !== undefined);
    await host.exposeFunction("__forward", (name, value) => events.push({ name, value }));
    const methods = await host.evaluate(() => {
      const names = [];
      const walk = (value, prefix) => {
        for (const [key, child] of Object.entries(value)) {
          const name = prefix ? `${prefix}.${key}` : key;
          if (typeof child === "function") names.push(name);
          else if (typeof child === "object") walk(child, name);
        }
      };
      walk(window.api, "");
      for (const name of names) {
        const keys = name.split(".");
        const method = keys.pop();
        if (/^on[A-Z]/.test(method)) keys.reduce((parent, key) => parent[key], window.api)[method]((value) => window.__forward(name, value));
      }
      return names;
    });
    const setup = `<script>(${installApi})(${JSON.stringify({ methods, platform: process.platform, pollMs: POLL_MS })})</script>`;
    indexHtml = fs.readFileSync(path.join(RENDERER, "index.html"), "utf8").replace("<head>", `<head>${setup}`);
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}
