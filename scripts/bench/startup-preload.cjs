const { ipcRenderer } = require("electron");

const now = () => performance.timeOrigin + performance.now();
const mark = (name) => ipcRenderer.send("bench:mark", name, now());
const MARKER = "측정용입력";
let phase = "shell";

function check() {
  if (phase === "shell" && document.querySelector("nav[aria-label='글 목록']")) {
    phase = "note";
    requestAnimationFrame(() => mark("shell"));
  }
  const editor = phase === "note" && document.querySelector(".note-prose[contenteditable='true']");
  if (editor && editor.textContent.length > 200) {
    phase = "typing";
    requestAnimationFrame(() => {
      mark("note");
      editor.focus();
      document.execCommand("insertText", false, MARKER);
    });
  }
  if (phase === "typing" && document.querySelector(".note-prose")?.textContent.includes(MARKER)) {
    phase = "done";
    observer.disconnect();
    requestAnimationFrame(() => mark("typed"));
  }
}

const observer = new MutationObserver(check);
observer.observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["contenteditable"] });
