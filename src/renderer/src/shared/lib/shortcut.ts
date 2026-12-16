import { formatForDisplay, type DisplayHotkey } from "@tanstack/react-hotkeys";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// 맥이 아니면 키 이름을 기호 대신 글자로 둔다 (예: Ctrl+Tab).
const PLAIN_KEYS = { Tab: "Tab", Enter: "Enter", Backspace: "Backspace", Escape: "Esc" };

/**
 * 단축키를 화면에 보일 글자로 바꾼다. TanStack Hotkeys의 `formatForDisplay`를 쓴다.
 * "Mod+Shift+H" → 맥은 "⇧⌘H"(애플 순서: ⌃⌥⇧⌘), 그 밖은 "Ctrl+Shift+H"
 * "Mod+Alt+1~3"처럼 안내용으로 묶은 키도 글자 그대로 보여 준다.
 */
export function shortcutLabel(shortcut: string, mac = isMac) {
  // 안내용 묶음 키("Mod+Alt+1~3")도 받으므로 검사하지 않은 글자로 넘긴다.
  const hotkey = shortcut.replace(/\bCtrl\b/g, "Control") as DisplayHotkey;
  return mac
    ? formatForDisplay(hotkey, { platform: "mac", separatorToken: "" })
    : formatForDisplay(hotkey, { platform: "windows", keyLabels: PLAIN_KEYS });
}

/** 명령 이름을 찾을 때: 띄어쓰기와 대소문자를 무시하고, 낱말마다 들어 있는지 본다. */
export function matchesCommand(query: string, ...texts: string[]) {
  const hay = texts.join(" ").toLowerCase().replace(/\s+/g, "");
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}
