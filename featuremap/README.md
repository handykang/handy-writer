# 화면 지도

소개 사이트의 [/featuremap/](https://handywriter.handykang.com/featuremap/) 에 나오는 지도입니다. 처음 온 사람에게 어떤 화면이 있고 어떤 순서로 쓰는지 보여 줍니다. [featuremap](https://github.com/handykang/featuremap) 으로 만듭니다.

| 할 일 | 명령 |
| --- | --- |
| 사이트에 붙일 지도 만들기 | `node featuremap/map.mjs build` (배포할 때 wrangler 가 알아서 실행) |
| 화면 모두 다시 찍기 | `pnpm build && node featuremap/map.mjs capture` |
| 이 브랜치가 바꾼 화면만 다시 찍기 | `pnpm build && node featuremap/map.mjs capture --affected` (목록만 보려면 `affected`) |
| PR 에 넣을 전후 표 만들기 | `node featuremap/map.mjs pr-table --out /tmp/pr-table` |
| 화면 하나만 다시 찍기 | `node featuremap/map.mjs capture --card spell` |
| 흐름 재생 다시 녹화하기 | `node featuremap/map.mjs record` |
| 홈 그림 다시 자르기 | `node featuremap/home-images.mjs` |

처음 찍을 때는 `pnpm exec playwright-core install chromium-headless-shell ffmpeg` 가 한 번 필요합니다.

- 읽기 모드(`--reader`)로 만듭니다. 카드에서 `title`, `subtitle`, `what`, `when`, `where` 만 보입니다. `when`("언제 보이나요")에는 그 화면이 필요한 때를, `where`("어디서 여나요")에는 여는 방법을 적습니다. 둘 다 공개되니 내부 정보를 적지 않습니다.
- `agent.codeRefs` 에는 그 화면을 그리는 코드 파일을 적습니다. `affected` 와 `capture --affected` 가 이것으로 바뀐 화면을 찾습니다. 공개하는 지도에는 들어가지 않습니다. 파일을 옮기거나 화면을 새로 만들면 함께 고칩니다.
- 글은 `scripts/demo-content.mjs` 의 견본만 씁니다. 실제 글로 찍지 않습니다.
- `serve-app.mjs` 가 앱을 창 없이 띄우고, 같은 화면을 브라우저 주소로 엽니다. `featuremap capture` 는 웹 주소만 찍을 수 있어서입니다.
- 앱 하나는 작업 폴더도 하나라 `concurrency: 1` 로 한 장씩 찍습니다. 모두 찍을 때만 흐름마다 앱을 따로 띄웁니다.
- 머리글의 내려받기 단추와 색은 `map.mjs` 에 적습니다. 소개 사이트의 단추를 바꾸면 함께 고칩니다.
- featuremap 을 새 버전으로 바꾸려면 `map.mjs` 의 `FEATUREMAP_COMMIT` 만 고치고 다시 build 합니다.
