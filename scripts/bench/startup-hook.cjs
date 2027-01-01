// electron -r 로 앱보다 먼저 읽힌다. 글이 화면에 나오고 글자가 실제로 들어간 시각을 잰다.
const { app, ipcMain, session } = require("electron");
const path = require("node:path");

const started = Number(process.env.BENCH_STARTED);
const marks = { main: Date.now() - started };

app.on("browser-window-created", () => (marks.window ??= Date.now() - started));
app.whenReady().then(() => {
  marks.ready = Date.now() - started;
  session.defaultSession.registerPreloadScript({ type: "frame", filePath: path.join(__dirname, "startup-preload.cjs") });
});
ipcMain.on("bench:mark", (_event, name, at) => {
  marks[name] = Math.round(at - started);
  if (name !== "typed") return;
  // 색인·git 확인 같은 뒤따르는 일이 끝난 뒤의 메모리도 함께 본다.
  setTimeout(() => {
    marks.metrics = app.getAppMetrics().map((m) => ({ type: m.type, pid: m.pid }));
    process.stdout.write(`BENCH ${JSON.stringify(marks)}\n`);
  }, 1500);
});
