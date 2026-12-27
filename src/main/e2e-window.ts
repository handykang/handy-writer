import type { BrowserWindowConstructorOptions } from "electron";

/**
 * E2E 테스트 실행에서 창을 띄우지 않고 macOS 포커스·Dock을 건드리지 않을지 결정한다.
 * - E2E 런처가 `HANDY_WRITER_E2E=1`을 넣어 기본 활성화한다.
 * - 화면을 직접 보며 디버깅할 때는 `HANDY_WRITER_E2E_SHOW=1`로 끌 수 있다.
 * - 일반 앱 실행(프로덕션·dev)에는 `HANDY_WRITER_E2E`가 없으므로 항상 false다.
 */
export function isE2eHiddenWindow(env: NodeJS.ProcessEnv = process.env): boolean {
  return env["HANDY_WRITER_E2E"] === "1" && env["HANDY_WRITER_E2E_SHOW"] !== "1";
}

export function createMainWindowOptions(preloadPath: string, hidden: boolean): BrowserWindowConstructorOptions {
  return {
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 520,
    show: false,
    title: "Handy Writer",
    ...(hidden ? { focusable: false, paintWhenInitiallyHidden: true } : {}),
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      ...(hidden ? { backgroundThrottling: false } : {}),
    },
  };
}
