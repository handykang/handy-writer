export type SaveStatus = "loading" | "saved" | "saving" | "error" | "conflict";

/** 입력이 멈춘 뒤 자동으로 저장할 때까지 기다리는 시간 */
export const SAVE_DELAY_MS = 600;
/** 저장에 실패하면 이 간격(초)으로 다시 시도한다. 마지막 간격을 계속 쓴다. */
const RETRY_SECONDS = [2, 4, 8, 16, 30];

interface NoteSaverOptions {
  /** 디스크에 있는 지금 내용 */
  read: () => Promise<string>;
  write: (content: string) => Promise<void>;
  /** 에디터의 지금 내용(파일 전체). 에디터가 이미 닫혔으면 null */
  serialize: () => string | null;
  onStatus: (status: SaveStatus) => void;
  /** 디스크에 쓴 내용 */
  onWritten: (content: string) => void;
  /** 저장하지 못했을 때. 이어지는 재시도에서는 부르지 않는다. */
  onFirstError: (error: unknown) => void;
}

/** 다른 프로그램이 바꾼 파일을 어떻게 할지: load면 화면에 불러오고, none이면 할 일이 없다. */
export type DiskChange = "load" | "none";

/**
 * 글 하나의 저장을 맡는다. 글을 잃지 않는 것이 먼저다.
 * - 저장은 한 번에 하나만 돈다. 쓰는 동안 또 고친 내용은 이어서 쓰고, 다 쓸 때까지 저장하지 않은 것으로 본다.
 * - 마지막으로 읽거나 쓴 뒤에 다른 프로그램이 파일을 바꿨으면 덮어쓰지 않고 충돌로 멈춘다.
 */
export class NoteSaver {
  private status: SaveStatus = "loading";
  /** 마지막으로 읽거나 쓴 디스크 내용 */
  private disk: string | null = null;
  private dirty = false;
  private theirs: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retries = 0;
  private running: Promise<void> | null = null;
  /** 지금 쓰고 있는 내용 */
  private writing: string | null = null;
  /** 쓰는 동안 또 저장을 부탁받은 내용 */
  private queued: string | null = null;

  constructor(private readonly options: NoteSaverOptions) {}

  /** 디스크에서 읽은 내용을 화면에 불러왔다. */
  loaded(raw: string) {
    this.disk = raw;
    this.dirty = false;
    this.theirs = null;
    this.setStatus("saved");
  }

  /** 글을 고쳤다. 입력이 멈추면 저장한다. */
  touch() {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** 고쳤고, 기다리지 않고 바로 저장한다. */
  touchNow() {
    this.dirty = true;
    return this.flush();
  }

  /** 아직 디스크에 쓰지 못한 내용이 있는지 */
  get unsaved() {
    return this.dirty || this.running !== null || this.status === "error" || this.status === "conflict";
  }

  /** 저장할 것이 있으면 지금 쓴다. 이미 쓰는 중이면 지금 내용까지 다 쓴 뒤에 끝난다. */
  flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    clearTimeout(this.retryTimer);
    // 충돌을 고를 때까지는 바깥 변경을 덮어쓰지 않는다.
    if (!this.dirty || this.theirs !== null) return this.running ?? Promise.resolve();
    // 글을 닫으면 에디터가 곧 사라지므로 내용은 부른 자리에서 바로 읽는다.
    const next = this.options.serialize();
    if (next === null) return this.running ?? Promise.resolve();
    this.dirty = false;
    this.queued = next;
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** 저장 실패에서 기다리지 않고 지금 다시 시도한다. 또 실패하면 다시 알린다. */
  retryNow() {
    this.retries = 0;
    return this.flush();
  }

  /** 다른 프로그램이 파일을 바꿨다고 알려 왔다. */
  diskChanged(raw: string): DiskChange {
    // 고르기를 기다리는 동안 또 바뀌면 마지막 바깥 내용을 보여 준다.
    if (this.theirs !== null) {
      if (raw !== this.theirs) this.stopForConflict(raw);
      return "none";
    }
    // 방금 우리가 쓴 내용이 뒤늦게 감지된 경우
    if (raw === this.disk || raw === this.writing) return "none";
    const mine = this.options.serialize();
    if (raw === mine) {
      this.disk = raw;
      return "none";
    }
    // 아직 저장하지 않은 내 변경이 있으면 덮어쓰지도, 버리지도 않고 고르게 한다.
    if (this.unsaved && mine !== this.disk) {
      this.stopForConflict(raw);
      return "none";
    }
    return "load";
  }

  /** 충돌에서 바깥 내용. 충돌이 아니면 null */
  get conflict() {
    return this.theirs;
  }

  /** 충돌에서 내 내용을 골랐다: 바깥 내용을 마지막으로 읽은 것으로 보고 다시 쓴다. */
  keepMine() {
    if (this.theirs === null) return Promise.resolve();
    this.disk = this.theirs;
    this.theirs = null;
    return this.touchNow();
  }

  dispose() {
    clearTimeout(this.saveTimer);
    clearTimeout(this.retryTimer);
  }

  private setStatus(status: SaveStatus) {
    this.status = status;
    this.options.onStatus(status);
  }

  private stopForConflict(theirs: string) {
    this.dirty = true;
    this.theirs = theirs;
    this.setStatus("conflict");
  }

  private async drain() {
    while (this.queued !== null) {
      const next = this.queued;
      this.queued = null;
      if (!(await this.save(next))) {
        this.queued = null;
        return;
      }
    }
  }

  /** 쓰고 나면 true, 멈춰야 하면 false */
  private async save(next: string): Promise<boolean> {
    if (next === this.disk) {
      this.setStatus("saved");
      return true;
    }
    this.setStatus("saving");
    this.writing = next;
    try {
      const disk = await this.options.read().catch(() => null);
      if (disk !== null && disk !== this.disk && disk !== next) {
        this.stopForConflict(disk);
        return false;
      }
      await this.options.write(next);
      this.disk = next;
      this.retries = 0;
      this.options.onWritten(next);
      this.setStatus(this.dirty || this.queued !== null ? "saving" : "saved");
      return true;
    } catch (error) {
      this.dirty = true;
      this.setStatus("error");
      if (this.retries === 0) this.options.onFirstError(error);
      const seconds = RETRY_SECONDS[Math.min(this.retries, RETRY_SECONDS.length - 1)]!;
      this.retries++;
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => void this.flush(), seconds * 1000);
      return false;
    } finally {
      this.writing = null;
    }
  }
}
