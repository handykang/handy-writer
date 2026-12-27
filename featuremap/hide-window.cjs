// 화면 지도를 찍는 동안 Electron 창이 뜨거나 포커스를 가져가지 않게 한다. (`electron -r` 로 먼저 불러온다)
const { app, BrowserWindow } = require("electron");

BrowserWindow.prototype.show = () => {};
app.dock?.hide();
