import { create } from "zustand";

import type { Sound } from "@/shared/lib/sounds/engine";
import { typeSound } from "@/shared/lib/sounds/type";

const EFFECTS_KEY = "handy-writer:sound-effects";
const TYPING_KEY = "handy-writer:sound-typing";
const LAMP_TYPING_KEY = "handy-writer:sound-lamp-typing";
const VOLUME_KEY = "handy-writer:sound-volume";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 저장하지 못해도 이번 실행에서는 그대로 쓴다.
  }
}

function readVolume() {
  const value = Number(read(VOLUME_KEY));
  return read(VOLUME_KEY) === null || Number.isNaN(value) ? 0.6 : Math.min(1, Math.max(0, value));
}

interface SoundSettingsState {
  /** 복사·삭제·AI 완료 같은 동작의 효과음 (기본 켜짐) */
  effects: boolean;
  /** 일반 모드에서 글자를 칠 때 나는 타자 소리 (기본 꺼짐) */
  typing: boolean;
  /** 타자기 조명 모드에서 나는 타자 소리 (기본 켜짐) */
  lampTyping: boolean;
  volume: number;
  setEffects: (effects: boolean) => void;
  setTyping: (typing: boolean) => void;
  setLampTyping: (lampTyping: boolean) => void;
  toggleLampTyping: () => void;
  setVolume: (volume: number) => void;
}

export const useSoundSettings = create<SoundSettingsState>((set) => ({
  effects: read(EFFECTS_KEY) !== "0",
  typing: read(TYPING_KEY) === "1",
  lampTyping: read(LAMP_TYPING_KEY) !== "0",
  volume: readVolume(),
  setEffects: (effects) => {
    save(EFFECTS_KEY, effects ? "1" : "0");
    set({ effects });
  },
  setTyping: (typing) => {
    save(TYPING_KEY, typing ? "1" : "0");
    set({ typing });
  },
  setLampTyping: (lampTyping) => {
    save(LAMP_TYPING_KEY, lampTyping ? "1" : "0");
    set({ lampTyping });
  },
  toggleLampTyping: () =>
    set((state) => {
      const next = !state.lampTyping;
      save(LAMP_TYPING_KEY, next ? "1" : "0");
      return { lampTyping: next };
    }),
  setVolume: (volume) => {
    save(VOLUME_KEY, String(volume));
    set({ volume });
  },
}));

/** 지금 모드(타자기 조명 vs 일반)에서 타이핑 소리가 켜져 있는지 확인한다. */
export function isTypingSoundEnabled(lampMode: boolean) {
  const state = useSoundSettings.getState();
  return lampMode ? state.lampTyping : state.typing;
}

/** 설정에서 효과음이 켜져 있을 때만 소리를 낸다. */
export function playEffect(sound: Sound) {
  if (useSoundSettings.getState().effects) sound.play();
}

/** 타자 소리 설정이 켜져 있을 때만 소리를 낸다. 음높이를 조금씩 달리해 기계처럼 들리지 않게 한다. */
export function playTyping() {
  if (useSoundSettings.getState().typing) typeSound.play({ pitch: 0.94 + Math.random() * 0.12, volume: 0.7 });
}
