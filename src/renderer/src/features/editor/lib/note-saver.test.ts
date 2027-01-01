import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoteSaver, SAVE_DELAY_MS, type SaveStatus } from "./note-saver";

/** 디스크 한 칸과 에디터 내용을 흉내 낸다. hold를 켜면 쓰기가 release()를 부를 때까지 끝나지 않는다. */
function setup(initial = "처음\n") {
  const world = { disk: initial, editor: initial as string | null, hold: false, fail: false, writes: [] as string[], errors: 0, status: "loading" as SaveStatus };
  let release = () => {};
  const saver = new NoteSaver({
    read: async () => world.disk,
    write: async (content) => {
      if (world.hold) await new Promise<void>((resolve) => (release = resolve));
      if (world.fail) throw new Error("ENOSPC");
      world.disk = content;
      world.writes.push(content);
    },
    serialize: () => world.editor,
    onStatus: (status) => (world.status = status),
    onWritten: () => {},
    onFirstError: () => world.errors++,
  });
  saver.loaded(initial);
  const type = (text: string) => {
    world.editor = text;
    saver.touch();
  };
  return { world, saver, type, release: () => release() };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("NoteSaver", () => {
  it("입력이 멈추면 한 번만 저장하고, 바뀐 것이 없으면 쓰지 않는다", async () => {
    const { world, type } = setup();
    type("가\n");
    type("가나\n");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(world.writes).toEqual(["가나\n"]);
    type("가나\n");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(world.writes).toHaveLength(1);
    expect(world.status).toBe("saved");
  });

  it("쓰는 동안은 저장하지 않은 것으로 보고, 그 사이 고친 내용까지 쓴 뒤에 끝난다", async () => {
    const { world, saver, type, release } = setup();
    world.hold = true;
    type("하나\n");
    const first = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.unsaved).toBe(true);
    type("하나 둘\n");
    let done = false;
    const second = saver.flush().then(() => (done = true));
    // 글을 닫으면 에디터가 바로 사라진다.
    world.editor = null;
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    release();
    await Promise.all([first, second]);
    expect(world.disk).toBe("하나 둘\n");
    expect(world.status).toBe("saved");
    expect(saver.unsaved).toBe(false);
  });

  it("느린 저장이 겹쳐도 내가 쓴 내용을 바깥 변경으로 착각하지 않는다", async () => {
    const { world, saver, type, release } = setup();
    world.hold = true;
    type("하나\n");
    const saving = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    type("하나 둘\n");
    // 우리가 쓰고 있는 내용이 파일 감시에 먼저 잡혔다.
    expect(saver.diskChanged("하나\n")).toBe("none");
    world.hold = false;
    release();
    await saving;
    await saver.flush();
    expect(world.writes).toEqual(["하나\n", "하나 둘\n"]);
    expect(saver.conflict).toBeNull();
  });

  it("저장하지 못하면 알리고 간격을 늘려 다시 시도한다", async () => {
    const { world, saver, type } = setup();
    world.fail = true;
    type("중요한 글\n");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(world.status).toBe("error");
    expect(saver.unsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(2000 + 4000);
    expect(world.errors).toBe(1);
    world.fail = false;
    await vi.advanceTimersByTimeAsync(8000);
    expect(world.disk).toBe("중요한 글\n");
    expect(saver.unsaved).toBe(false);
  });

  it("쓰기 직전에 바깥에서 바뀐 것을 보면 덮어쓰지 않고, 내 내용을 고르면 그때 쓴다", async () => {
    const { world, saver, type } = setup();
    type("내 글\n");
    world.disk = "남의 글\n";
    await saver.flush();
    expect(world.status).toBe("conflict");
    expect(saver.conflict).toBe("남의 글\n");
    expect(world.disk).toBe("남의 글\n");
    await saver.flush();
    expect(world.disk).toBe("남의 글\n");
    await saver.keepMine();
    expect(world.disk).toBe("내 글\n");
    expect(saver.conflict).toBeNull();
  });

  it("고친 것이 없으면 바깥 변경을 불러오고, 고친 것이 있으면 충돌로 멈춘다", () => {
    const clean = setup();
    expect(clean.saver.diskChanged("바깥\n")).toBe("load");
    // 연 직후 내용은 그대로인데 고쳤다는 신호만 온 경우
    clean.saver.touch();
    expect(clean.saver.diskChanged("바깥\n")).toBe("load");

    const edited = setup();
    edited.type("내 글\n");
    expect(edited.saver.diskChanged("바깥\n")).toBe("none");
    expect(edited.saver.conflict).toBe("바깥\n");
    edited.saver.diskChanged("바깥 둘째\n");
    expect(edited.saver.conflict).toBe("바깥 둘째\n");
  });
});
