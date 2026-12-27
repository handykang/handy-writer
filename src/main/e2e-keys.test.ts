import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * E2E 테스트가 에디터 커서 이동·선택에 Windows/Linux 전용 Home·End 키를 직접 쓰지 않는지 검사한다.
 * macOS에서는 Home·End가 스크롤, Shift+Home·End가 문서 전체 선택으로 동작하므로
 * e2e/helpers.mjs의 LINE_START·LINE_END·SELECT_LINE_START·SELECT_LINE_END·DOC_START·DOC_END를 써야 한다.
 * 위젯 자체의 Home·End 단축키(예: 변경 기록 캐러셀)를 검증하는 줄에는 `// e2e-widget-key` 주석으로 예외를 표시한다.
 */

const E2E_DIR = join(import.meta.dirname, "..", "..", "e2e");
const RAW_HOME_END_PRESS = /\.press\(\s*(["'`])(?:(?:Shift|Control)\+)?(?:Home|End)\1\s*\)/;

function findRawHomeEndPresses() {
  const violations: string[] = [];
  for (const name of readdirSync(E2E_DIR).filter((file) => file.endsWith(".e2e.mjs")).sort()) {
    const lines = readFileSync(join(E2E_DIR, name), "utf8").split("\n");
    lines.forEach((line, index) => {
      if (line.includes("e2e-widget-key")) return;
      if (RAW_HOME_END_PRESS.test(line)) {
        violations.push(`${name}:${index + 1}: ${line.trim()}`);
      }
    });
  }
  return violations;
}

describe("E2E 플랫폼 키 호환성", () => {
  it("E2E 테스트는 raw Home·End press 대신 helpers.mjs의 플랫폼 키 상수를 쓴다", () => {
    expect(findRawHomeEndPresses()).toEqual([]);
  });
});
