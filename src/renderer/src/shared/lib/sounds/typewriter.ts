import { defineSound } from "./engine";

/** 타자기 일반 키 타건음: 맑은 접점 클릭, 금속 이스케이프먼트 잔향, 따뜻한 목재 플래튼 울림 */
export const typewriterKeySound = defineSound({
  name: "TypewriterKey",
  duration: 0.06,
  vary: 0.09,
  room: 0.08,
  build: (v) => {
    v.click({ freq: 3400, q: 1.35, decay: 0.006, gain: 0.56 });
    v.click({ freq: 6400, q: 2.8, at: 0.004, decay: 0.0025, gain: 0.14 });
    v.strike({ freq: 310, material: "wood", bend: 1.18, at: 0.003, decay: 0.028, gain: 0.36 });
  },
});

/** 스페이스바: 약간 낮고 묵직한 타건감과 스태빌라이저 잔향 */
export const typewriterSpaceSound = defineSound({
  name: "TypewriterSpace",
  duration: 0.085,
  vary: 0.06,
  room: 0.1,
  build: (v) => {
    v.click({ freq: 2050, q: 1.1, decay: 0.008, gain: 0.52 });
    v.strike({ freq: 195, material: "wood", bend: 1.24, at: 0.002, decay: 0.045, gain: 0.46 });
    v.strike({ freq: 420, material: "plastic", bend: 1.05, at: 0.004, decay: 0.03, gain: 0.2 });
  },
});

/** 백스페이스: 낮고 절제된 역방향 래칫 클릭 */
export const typewriterBackspaceSound = defineSound({
  name: "TypewriterBackspace",
  duration: 0.07,
  vary: 0.06,
  room: 0.08,
  build: (v) => {
    v.click({ freq: 2450, q: 1.5, decay: 0.006, gain: 0.46 });
    v.strike({ freq: 230, material: "wood", bend: 1.12, at: 0.002, decay: 0.032, gain: 0.34 });
    v.strike({ freq: 1650, material: "metal", bend: 1.02, at: 0.005, decay: 0.018, gain: 0.1 });
  },
});

/** 엔터(캐리지 리턴): 은은한 황동 벨 딩 + 부드러운 레일 슬라이드 + 왼쪽 멈춤쇠 안착음 */
export const typewriterReturnSound = defineSound({
  name: "TypewriterReturn",
  duration: 0.44,
  vary: 0.015,
  room: 0.24,
  build: (v) => {
    // 은은한 캐리지 리턴 종소리 (F6, 과하지 않게 낮춘 게인)
    v.click({ freq: 3800, q: 1.6, decay: 0.003, gain: 0.16 });
    v.strike({ freq: 1396.9, material: "bell", bend: 1.002, decay: 0.36, gain: 0.24 });
    v.tone({ freq: 2793.8, decay: 0.18, gain: 0.08 });
    // 캐리지가 왼쪽으로 미끄러지는 짧은 금속/공기 마찰음
    v.noise({ filter: "bandpass", freq: 1600, to: 680, q: 1.4, at: 0.01, attack: 0.015, decay: 0.11, gain: 0.22 });
    // 왼쪽 멈춤쇠에 부드럽게 안착하는 소리
    v.click({ freq: 1950, q: 1.3, at: 0.11, decay: 0.006, gain: 0.34 });
    v.strike({ freq: 180, material: "wood", bend: 1.15, at: 0.115, decay: 0.04, gain: 0.3 });
  },
});

/** 사운드 토글 버튼 등 가벼운 촉각 스위치 클릭 */
export const typewriterToggleSound = defineSound({
  name: "TypewriterToggle",
  duration: 0.06,
  vary: 0.03,
  room: 0.09,
  build: (v) => {
    v.click({ freq: 3600, q: 2.2, decay: 0.004, gain: 0.32 });
    v.strike({ freq: 1480, material: "glass", bend: 1.01, at: 0.002, decay: 0.024, gain: 0.18 });
  },
});
