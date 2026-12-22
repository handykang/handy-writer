import { getAudioContext } from "@/shared/lib/audio-context";
import { typeSound } from "@/shared/lib/sounds/type";
import {
  typewriterBackspaceSound,
  typewriterKeySound,
  typewriterReturnSound,
  typewriterSpaceSound,
} from "@/shared/lib/sounds/typewriter";

export type TypingSoundKind = "key" | "space" | "backspace" | "return";

export interface TypingKeyEventLike {
  key: string;
  code?: string;
  keyCode?: number;
  isComposing?: boolean;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

const IME_TYPING_CODE_RE =
  /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Backquote|Comma|Period|Slash|IntlBackslash)$/;

/** 키보드 이벤트를 타자기 사운드 종류로 분류한다. 단축키·방향키·수식키는 무시한다. */
export function classifyTypingKey(event: TypingKeyEventLike): TypingSoundKind | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;

  const { key, code = "", isComposing = false, keyCode = 0 } = event;
  if (code === "Enter" || code === "NumpadEnter" || key === "Enter") return "return";
  if (code === "Space" || key === " ") return "space";
  if (code === "Backspace" || key === "Backspace" || code === "Delete" || key === "Delete") return "backspace";

  if (key === "Process" || isComposing || keyCode === 229) {
    return IME_TYPING_CODE_RE.test(code) ? "key" : null;
  }

  if (key.length === 1) return "key";
  return null;
}

export interface TypingSoundGateOptions {
  keyMinMs?: number;
  imeMinMs?: number;
  returnMinMs?: number;
  repeatMinMs?: number;
}

export interface TypingSoundGateMeta {
  code?: string;
  isComposing?: boolean;
  repeat?: boolean;
  now?: number;
}

/** 한글 IME 조합 중 중복 keydown, 빠른 repeat, 엔터 이중 울림을 걸러낸다. */
export function createTypingSoundGate({
  keyMinMs = 18,
  imeMinMs = 35,
  returnMinMs = 120,
  repeatMinMs = 55,
}: TypingSoundGateOptions = {}) {
  let lastPlayedAt = -Infinity;
  let lastKind: TypingSoundKind | null = null;
  let lastCode = "";
  let lastReturnAt = -Infinity;

  return {
    shouldPlay(kind: TypingSoundKind, meta: TypingSoundGateMeta = {}): boolean {
      const now = meta.now ?? performance.now();
      const code = meta.code ?? "";
      const elapsed = now - lastPlayedAt;

      if (kind === "return" && now - lastReturnAt < returnMinMs) return false;
      if (meta.repeat && elapsed < repeatMinMs) return false;
      if (meta.isComposing && kind === "key" && elapsed < imeMinMs && (lastKind === "key" || (code !== "" && code === lastCode))) {
        return false;
      }
      if (elapsed < keyMinMs) return false;

      lastPlayedAt = now;
      lastKind = kind;
      lastCode = code;
      if (kind === "return") lastReturnAt = now;
      return true;
    },
    reset() {
      lastPlayedAt = -Infinity;
      lastKind = null;
      lastCode = "";
      lastReturnAt = -Infinity;
    },
  };
}

/** 사용자 제스처 시점에 오디오 컨텍스트를 안전하게 깨운다. */
export function unlockAudioContext(): boolean {
  try {
    return getAudioContext() !== null;
  } catch {
    return false;
  }
}

export interface PlayTypewriterKeyOptions {
  repeat?: boolean;
  lampMode?: boolean;
  random?: () => number;
}

/** 종류별 타자기 합성 사운드를 미세한 음높이·음량 변화와 함께 재생한다. */
export function playTypewriterKey(
  kind: TypingSoundKind,
  { repeat = false, lampMode = true, random = Math.random }: PlayTypewriterKeyOptions = {},
): boolean {
  const rand = random();
  const randVol = random();
  const repeatScale = repeat ? 0.8 : 1;

  try {
    if (kind === "return") {
      typewriterReturnSound.play({
        pitch: 0.985 + rand * 0.03,
        volume: 0.72 * repeatScale,
      });
      return true;
    }
    if (kind === "space") {
      typewriterSpaceSound.play({
        pitch: 0.95 + rand * 0.08,
        volume: (0.68 + randVol * 0.12) * repeatScale,
      });
      return true;
    }
    if (kind === "backspace") {
      typewriterBackspaceSound.play({
        pitch: 0.96 + rand * 0.08,
        volume: (0.62 + randVol * 0.1) * repeatScale,
      });
      return true;
    }
    const recipe = lampMode ? typewriterKeySound : typeSound;
    recipe.play({
      pitch: 0.93 + rand * 0.14,
      volume: (lampMode ? 0.68 + randVol * 0.14 : 0.64 + randVol * 0.12) * repeatScale,
    });
    return true;
  } catch {
    return false;
  }
}
