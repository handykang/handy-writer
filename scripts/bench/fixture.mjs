// 측정용 작업 폴더. 늘 같은 내용이 나오게 난수 씨앗을 고정한다. 실제 글은 쓰지 않는다.
import fs from "node:fs";
import path from "node:path";

const SENTENCES = [
  "아침 일찍 항구로 내려가니 배가 막 들어오고 있었다.",
  "바람은 어제보다 잦아들었고 물빛은 한결 맑아졌다.",
  "그는 수첩을 꺼내 방금 본 장면을 짧게 적어 두었다.",
  "몇일 동안 비가 내려서 길이 아직 젖어 있었다.",
  "시장 골목 끝에는 오래된 국숫집이 하나 남아 있었다.",
  "주인은 말없이 육수를 붓고 고명을 얹어 내주었다.",
  "창밖으로 지나가는 사람들의 걸음이 조금씩 빨라졌다.",
  "할수있는 일을 모두 마치고 나서야 겨우 숨을 돌렸다.",
  "저녁이 되자 등대에 불이 켜지고 파도 소리가 커졌다.",
  "나는 이 문장을 몇 번이나 고쳐 썼지만 마음에 들지 않았다.",
];

function random(seed) {
  let state = seed;
  return () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
}

/** 제목·문단·목록·인용·표·코드·링크·태그가 섞인 글. chars는 대략의 글자 수 */
export function makeNote(title, chars, seed = 1, links = []) {
  const next = random(seed);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const paragraph = () => Array.from({ length: 3 + Math.floor(next() * 4) }, () => pick(SENTENCES)).join(" ");
  const parts = [`# ${title}`];
  let size = 0;
  for (let i = 1; size < chars; i++) {
    const block = [];
    if (i % 8 === 1) block.push(`## ${Math.ceil(i / 8)}장 ${pick(["항구", "시장", "등대", "골목", "바다"])}`);
    block.push(paragraph());
    if (i % 5 === 0) block.push(`- ${pick(SENTENCES)}\n- ${pick(SENTENCES)}\n- ${pick(SENTENCES)}`);
    if (i % 11 === 0) block.push(`> ${pick(SENTENCES)}`);
    if (i % 17 === 0) block.push("| 날짜 | 장소 |\n| --- | --- |\n| 월요일 | 항구 |\n| 화요일 | 시장 |");
    if (i % 23 === 0) block.push("```js\nconst days = [1, 2, 3].map((day) => day * 2);\nconsole.log(days);\n```");
    if (links.length && i % 4 === 0) block.push(`이어지는 이야기는 [[${pick(links)}]]에 적었다. #여행 #기록`);
    const text = block.join("\n\n");
    size += text.length;
    parts.push(text);
  }
  return `${parts.join("\n\n")}\n`;
}

export const LONG_NOTE = "긴 글";
export const SHORT_NOTE = "짧은 글";

/** 작업 폴더를 만들고 글 이름을 돌려준다. */
export function writeWorkspace(root, { notes = 300, longChars = 50_000 } = {}) {
  const names = Array.from({ length: notes }, (_, i) => `글 ${String(i + 1).padStart(4, "0")}`);
  for (const [i, name] of names.entries()) {
    const file = path.join(root, `${1 + (i % 12)}장`, `${name}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, makeNote(name, 2000, i + 2, names));
  }
  fs.writeFileSync(path.join(root, `${SHORT_NOTE}.md`), makeNote(SHORT_NOTE, 1500, 7, names));
  fs.writeFileSync(path.join(root, `${LONG_NOTE}.md`), makeNote(LONG_NOTE, longChars, 9, names));
  return names;
}
