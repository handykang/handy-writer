import { describe, expect, it } from "vitest";

import { APP_HOTKEYS } from "./hotkeys";
import { matchesCommand, shortcutLabel } from "./shortcut";

describe("shortcutLabel", () => {
  it("맥은 기호를 애플 순서로, 그 밖은 Ctrl로 보여 준다", () => {
    expect(shortcutLabel("Mod+Shift+H", true)).toBe("⇧⌘H");
    expect(shortcutLabel("Mod+Shift+H", false)).toBe("Ctrl+Shift+H");
    expect(shortcutLabel("Mod+,", true)).toBe("⌘,");
    expect(shortcutLabel("F1", true)).toBe("F1");
  });

  it("맥이 아니면 이전과 같은 글자를 낸다", () => {
    expect(shortcutLabel("Ctrl+Tab", false)).toBe("Ctrl+Tab");
    expect(shortcutLabel("Control+Shift+Tab", false)).toBe("Ctrl+Shift+Tab");
    expect(shortcutLabel("Mod+\\", false)).toBe("Ctrl+\\");
    expect(shortcutLabel("Mod+Alt+[", false)).toBe("Ctrl+Alt+[");
    expect(shortcutLabel("Mod+Alt+1~3", false)).toBe("Ctrl+Alt+1~3");
  });

  it("키 자리로 맞추는 단축키도 글자로 보여 준다", () => {
    expect(shortcutLabel(APP_HOTKEYS.sidebar, false)).toBe("Ctrl+Alt+[");
    expect(shortcutLabel(APP_HOTKEYS.rightPanel, true)).toBe("⌥⌘]");
    expect(shortcutLabel(APP_HOTKEYS.nextTab, true)).toBe("⌃⇥");
  });
});

describe("matchesCommand", () => {
  it("띄어쓰기와 대소문자를 무시하고 낱말마다 찾는다", () => {
    expect(matchesCommand("변경 기록", "변경 기록 보기")).toBe(true);
    expect(matchesCommand("변경기록", "변경 기록 보기")).toBe(true);
    expect(matchesCommand("pdf 내보", "PDF로 내보내기")).toBe(true);
    expect(matchesCommand("git", "Git 화면 열기", "커밋")).toBe(true);
    expect(matchesCommand("없는말", "변경 기록 보기")).toBe(false);
  });
});
