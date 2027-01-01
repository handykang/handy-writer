# 기능 목록과 확인 방법

기준 커밋 `954df5c` (0.1.47). 고치기 전과 후에 같은 방법으로 확인한다.
`e2e/…`는 숨긴 창에서 도는 `node e2e/<이름>.e2e.mjs`, `단위`는 `pnpm test`, `화면`은 `node scripts/bench/ui-shots.mjs`, `포장`은 `dist/`의 앱을 직접 띄우는 확인이다. 자세한 동작은 [reference.md](../reference.md)에 있다.

## 글쓰기

| 기능 | 확인 |
| --- | --- |
| 작업 폴더 고르기, 기본 폴더, 시작 안내 | e2e/app, e2e/usability, 화면 welcome·onboarding |
| 자동 저장, 탭·글을 바꿀 때 저장, 창 닫을 때 저장 | e2e/app, e2e/keep-safe, 단위 note-saver |
| `/` 블록 메뉴, 블록 손잡이(종류·복제·삭제·끌기), 블록 단축키 | e2e/blocks, e2e/usability |
| 선택 서식 막대, Tab으로 종류 메뉴 | e2e/blocks, 화면 bubble-toolbar |
| 한글 조합(IME) 입력 | e2e/ime |
| 제목·이름 바꾸기, 본문 첫 제목과 맞추기 | e2e/title |
| 코드 블록(언어 바꾸기, 복사, 색) | e2e/code-block |
| 표 편집 막대 | e2e/editor-tools |
| 각주 | e2e/footnote-tabs, 단위 footnote |
| 그림·표 번호와 상호 참조 | e2e/style-xref, 단위 cross-ref |
| `[[위키링크]]` 자동완성·이동·없는 글 표시 | e2e/app, e2e/usability |
| 글 끼워 넣기 `![[글#절]]` | e2e/embed-click, 단위 embed |
| 이미지·영상·PDF 첨부(붙이기, 끌기, 라벨, 크기) | e2e/app, e2e/editor-tools |
| 첨부 zip 받기, 이미지 자르기, 나란히 놓기 | e2e/attachments-zip, e2e/crop, e2e/image-row |
| 글 안에서 찾기·바꾸기 | e2e/editor-tools, 단위 find-replace |
| 글자 수·원고지·목표 분량 | e2e/writing, 단위 text-stats·doc-stats |
| A4 쪽 수와 구분선 | e2e/export, 단위 page-estimate |
| 오늘 쓴 양, 연속 기록, 하루 목표 | e2e/writing, 단위 writing-stats |
| 글 너비, 사이드바·패널 너비와 접기 | e2e/editor-width, e2e/panel-width |
| 왼쪽 떠 있는 목차와 고정 | e2e/outline-hover |
| 오른쪽 눈금 미니맵, 미리보기, 검색 | e2e/scroll-peek, 단위 outline-items |
| 집중 모드, 타자기 스크롤 | e2e/focus |
| 타자기 조명 모드, 타건음 | e2e/typewriter-lamp, e2e/sound |
| 소리 내어 읽기 | e2e/read-aloud |

## 정리하고 찾기

| 기능 | 확인 |
| --- | --- |
| 폴더 트리, 저장소별 트리, 우클릭 메뉴, 이름 바꾸기, 휴지통 | e2e/tree-menu |
| 끌어서 옮기기 | e2e/tree-dnd |
| 즐겨찾기 | e2e/tree-menu, e2e/usability |
| 전체 검색, 명령 팔레트, 단축키 안내, 도움말 | e2e/usability, e2e/help, e2e/hotkeys |
| 탭(새 탭, 순서, 닫기, 다시 열기, 미리보기) | e2e/footnote-tabs, e2e/tab-preview |
| 분할 화면(최대 3칸) | e2e/split-drag |
| 태그, 태그 추천, 속성 표, 백링크 | e2e/extract-tags, e2e/usability |
| 그래프 | e2e/app, 화면 graph |
| 링크 자동 수정(이름 바꿀 때) | e2e/title, 단위 rename-links |
| 설정, 테마, 글꼴, 언어 4종 | e2e/settings, e2e/korean-tools, 화면 write-* |

## 다듬기

| 기능 | 확인 |
| --- | --- |
| 맞춤법(규칙·온라인), 맞춤법 탭, 건너뛰기·무시 | e2e/spell-panel, 단위 spell-check·online-spell |
| 문장 다듬기, 표기 통일, 내 표기 사전 | e2e/style-xref, e2e/polish, 단위 style-lint·consistency |
| 한국어 전용 기능 끄고 켜기 | e2e/korean-tools |

## 가져오기·내보내기·원고

| 기능 | 확인 |
| --- | --- |
| 링크에서 가져오기(Readability), 유튜브 | e2e/extract-tags, 단위 extract |
| 마크다운·HTML·PDF·Word, 서식 복사 | e2e/export, 단위 export-html·docx, 포장 |
| 원고 묶기 | e2e/export, 단위 manuscript |

## AI (가짜 응답으로만)

| 기능 | 확인 |
| --- | --- |
| Claude Code 연결·로그인·모델 고르기 | e2e/ai-login, e2e/ai-provider |
| API 키·OpenAI 호환 주소, 키 암호화 | e2e/ai-provider, 단위 ai |
| 교정·다듬기·이어 쓰기 | e2e/polish, e2e/app |
| 퇴고(2패스, 에디터 위 표시, 아래 HUD, 적용·제외) | e2e/revise |
| 글쓰기 룰·퇴고 룰·이 글의 퇴고 룰 | e2e/revise, e2e/polish |
| 초안 만들기(목차→초안, 참고 글) | e2e/draft, e2e/draft-sources |
| 템플릿 블록 | e2e/templates |

## 안전하게 쓰기

| 기능 | 확인 |
| --- | --- |
| 손대지 않은 블록은 원문 그대로 | e2e/keep-safe, 단위 source-keeper·markdown-roundtrip |
| 저장 실패 재시도, 바깥 변경 충돌 | e2e/keep-safe, 단위 note-saver |
| git 커밋·동기화·자동화·충돌 해결 | e2e/git-sync, e2e/save-commit |
| 변경 기록 | e2e/history |
| 오류 로그 | e2e/log |
| 창을 숨긴 채 시험 | e2e/headless-window |
| 자동 업데이트, 설치 파일 이름, 임시 서명 | 단위 updater·mac-self-update, 포장 |

## 그대로 두는 사용자 데이터

- 앱 데이터 폴더: `config.json`, `writing-stats.json`, `ai-settings.json`, `logs/`, 화면 설정(`handy-writer:*`).
- 작업 폴더: `.md` 글, 첨부, `.handy-writer/`(룰, 템플릿, 표기 사전, 원고).
- 글의 줄바꿈(LF·CRLF), BOM, frontmatter, 권한, 파일 이름.

## 소개 사이트 (`site/`)

주소 `/`와 언어별 화면, 내려받기 링크, 메타·OG·구조화 데이터, `robots.txt`·`sitemap.xml`. 로컬에서 정적으로 띄워 분석 요청을 막고 확인한다.
