/** 화면에 보여 줄 오류 문구. 메인 프로세스에서 온 오류에 Electron이 붙이는 머리말은 뗀다. */
export function errorText(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}
