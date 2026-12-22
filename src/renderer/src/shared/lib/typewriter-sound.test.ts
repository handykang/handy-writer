// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isTypingSoundEnabled, useSoundSettings } from "./sound-settings";
import { classifyTypingKey, createTypingSoundGate, playTypewriterKey, unlockAudioContext } from "./typewriter-sound";

function createFakeAudioContext(initialState: AudioContextState = "suspended") {
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    connect: vi.fn(function (this: unknown) {
      return this;
    }),
  });
  const ctx = {
    state: initialState,
    sampleRate: 44100,
    currentTime: 0,
    destination: node(),
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    close: vi.fn(async () => {}),
    createGain: vi.fn(() => ({ ...node(), gain: param() })),
    createOscillator: vi.fn(() => ({
      ...node(),
      type: "sine",
      frequency: param(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBuffer: vi.fn((channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
      numberOfChannels: channels,
      length,
    })),
    createBufferSource: vi.fn(() => ({
      ...node(),
      buffer: null,
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...node(),
      type: "bandpass",
      Q: param(),
      frequency: param(),
    })),
    createConvolver: vi.fn(() => ({
      ...node(),
      buffer: null,
    })),
  };
  return ctx;
}

describe("classifyTypingKey", () => {
  it("일반 키, 스페이스바, 백스페이스, 엔터를 구분한다", () => {
    expect(classifyTypingKey({ key: "a", code: "KeyA" })).toBe("key");
    expect(classifyTypingKey({ key: " ", code: "Space" })).toBe("space");
    expect(classifyTypingKey({ key: "Backspace", code: "Backspace" })).toBe("backspace");
    expect(classifyTypingKey({ key: "Delete", code: "Delete" })).toBe("backspace");
    expect(classifyTypingKey({ key: "Enter", code: "Enter" })).toBe("return");
  });

  it("한글 IME 조합 키(Process / 229)는 실제 글자 키 코드일 때만 소리를 낸다", () => {
    expect(classifyTypingKey({ key: "Process", code: "KeyG", isComposing: true, keyCode: 229 })).toBe("key");
    expect(classifyTypingKey({ key: "Process", code: "ShiftLeft", isComposing: true, keyCode: 229 })).toBeNull();
    expect(classifyTypingKey({ key: "Process", code: "ArrowLeft", isComposing: true, keyCode: 229 })).toBeNull();
  });

  it("단축키·수식키·탐색키는 무시한다", () => {
    expect(classifyTypingKey({ key: "s", code: "KeyS", metaKey: true })).toBeNull();
    expect(classifyTypingKey({ key: "c", code: "KeyC", ctrlKey: true })).toBeNull();
    expect(classifyTypingKey({ key: "a", code: "KeyA", altKey: true })).toBeNull();
    expect(classifyTypingKey({ key: "Shift", code: "ShiftLeft" })).toBeNull();
    expect(classifyTypingKey({ key: "Escape", code: "Escape" })).toBeNull();
    expect(classifyTypingKey({ key: "ArrowDown", code: "ArrowDown" })).toBeNull();
  });
});

describe("createTypingSoundGate", () => {
  it("IME 중복 입력과 빠른 엔터 이중 울림을 걸러낸다", () => {
    const gate = createTypingSoundGate();
    expect(gate.shouldPlay("key", { code: "KeyG", isComposing: true, now: 100 })).toBe(true);
    expect(gate.shouldPlay("key", { code: "KeyG", isComposing: true, now: 120 })).toBe(false);
    expect(gate.shouldPlay("key", { code: "KeyK", isComposing: true, now: 150 })).toBe(true);

    expect(gate.shouldPlay("return", { code: "Enter", now: 200 })).toBe(true);
    expect(gate.shouldPlay("return", { code: "Enter", now: 260 })).toBe(false);
    expect(gate.shouldPlay("return", { code: "Enter", now: 350 })).toBe(true);
  });

  it("길게 누른 repeat 키는 적당한 간격으로만 재생한다", () => {
    const gate = createTypingSoundGate();
    expect(gate.shouldPlay("key", { code: "KeyA", repeat: true, now: 100 })).toBe(true);
    expect(gate.shouldPlay("key", { code: "KeyA", repeat: true, now: 130 })).toBe(false);
    expect(gate.shouldPlay("key", { code: "KeyA", repeat: true, now: 170 })).toBe(true);
  });
});

describe("타자기 소리 설정 및 Web Audio 안전 동작", () => {
  const originalAudioContext = window.AudioContext;

  beforeEach(() => {
    localStorage.clear();
    useSoundSettings.setState({ effects: true, typing: false, lampTyping: true, volume: 0.6 });
  });

  afterEach(() => {
    Object.defineProperty(window, "AudioContext", { value: originalAudioContext, configurable: true, writable: true });
    vi.restoreAllMocks();
  });

  it("타자기 조명 모드에서는 기본 ON, 일반 모드에서는 기본 OFF이며 저장된다", () => {
    expect(isTypingSoundEnabled(true)).toBe(true);
    expect(isTypingSoundEnabled(false)).toBe(false);

    useSoundSettings.getState().toggleLampTyping();
    expect(isTypingSoundEnabled(true)).toBe(false);
    expect(localStorage.getItem("handy-writer:sound-lamp-typing")).toBe("0");
  });

  it("모킹된 AudioContext에서 suspended resume과 합성 노드를 안전하게 호출한다", () => {
    const fakeCtx = createFakeAudioContext("suspended");
    const AudioContextMock = vi.fn(function () {
      return fakeCtx;
    });
    Object.defineProperty(window, "AudioContext", { value: AudioContextMock, configurable: true, writable: true });

    expect(unlockAudioContext()).toBe(true);
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);

    expect(playTypewriterKey("key", { lampMode: true, random: () => 0.5 })).toBe(true);
    expect(playTypewriterKey("space", { lampMode: true, random: () => 0.3 })).toBe(true);
    expect(playTypewriterKey("backspace", { lampMode: true, random: () => 0.7 })).toBe(true);
    expect(playTypewriterKey("return", { lampMode: true, random: () => 0.4 })).toBe(true);
    expect(fakeCtx.createOscillator).toHaveBeenCalled();
    expect(fakeCtx.createBufferSource).toHaveBeenCalled();
    expect(fakeCtx.createConvolver).toHaveBeenCalled();
  });

  it("AudioContext가 없거나 예외를 던져도 오류 없이 무음 폴백한다", async () => {
    vi.resetModules();
    Object.defineProperty(window, "AudioContext", {
      value: vi.fn(function () {
        throw new Error("Audio unavailable");
      }),
      configurable: true,
      writable: true,
    });
    const fresh = await import("./typewriter-sound");
    expect(fresh.unlockAudioContext()).toBe(false);
    expect(fresh.playTypewriterKey("key")).toBe(true);
  });
});
