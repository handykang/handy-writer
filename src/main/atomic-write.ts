import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

let sequence = 0;

/**
 * 임시 파일에 쓴 뒤 이름을 바꿔서, 쓰는 도중에 다른 프로그램이 반쯤 쓰인 파일을 읽지 않게 한다.
 * 바꿔 끼우기 전에 디스크까지 내려 써서 전원이 꺼져도 빈 파일이 남지 않고, 쓰지 못하면 원래 파일은 그대로 두고 임시 파일만 지운다.
 */
export async function writeFileAtomic(file: string, content: string) {
  await mkdir(dirname(file), { recursive: true });
  const mode = await stat(file).then((info) => info.mode, () => undefined);
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}-${++sequence}.tmp`);
  try {
    const handle = await open(tmp, "w", mode);
    try {
      await handle.writeFile(content, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, file);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}
