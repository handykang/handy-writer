# 화면 지도

소개 사이트의 [/featuremap/](https://handywriter.handykang.com/featuremap/) 에 나오는 지도입니다. 처음 온 사람에게 어떤 화면이 있고 어떤 순서로 쓰는지 보여 줍니다. [featuremap](https://github.com/handykang/featuremap) 으로 만듭니다.

| 할 일 | 명령 |
| --- | --- |
| 사이트에 붙일 지도 만들기 | `node featuremap/map.mjs build` (배포할 때 wrangler 가 알아서 실행) |
| 화면 모두 다시 찍기 | `pnpm build && node featuremap/map.mjs capture` |
| 화면 하나만 다시 찍기 | `node featuremap/map.mjs capture --card spell` |
| 흐름 재생 다시 녹화하기 | `node featuremap/map.mjs record` |
| 홈 그림 다시 자르기 | `node featuremap/home-images.mjs` |

처음 찍을 때는 `pnpm exec playwright-core install chromium-headless-shell ffmpeg` 가 한 번 필요합니다.

- 읽기 모드(`--reader`)로 만듭니다. 카드에서 `title`, `subtitle`, `what`, `when` 만 보이고, `when` 은 "언제 보이나요" 아래에 나오니 화면을 여는 방법을 적습니다.
- 저장소도 공개라 카드에 `agent`(코드 경로, 테스트 경로)를 넣지 않습니다.
- 글은 `scripts/demo-content.mjs` 의 견본만 씁니다. 실제 글로 찍지 않습니다.
- `serve-app.mjs` 가 앱을 창 없이 띄우고, 같은 화면을 브라우저 주소로 엽니다. `featuremap capture` 는 웹 주소만 찍을 수 있어서입니다.
- featuremap 을 새 버전으로 바꾸려면 `map.mjs` 의 `FEATUREMAP_COMMIT` 만 고치고 다시 build 합니다.
