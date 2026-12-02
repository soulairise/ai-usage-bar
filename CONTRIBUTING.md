# 기여하기

AI Usage Bar에 관심 가져 주셔서 고맙습니다. 작은 고침도 환영합니다.

## 기여 순서

1. 저장소를 **Fork** 합니다.
2. 새 브랜치를 만듭니다. 예: `git checkout -b feat/windows-text-color`
3. 개발 환경을 준비합니다(Node.js 20 이상).
   ```bash
   npm install
   npm start        # 앱 실행(맥은 메뉴 막대, 윈도우는 트레이)
   npm test         # 수집기 파서 단위 테스트
   npm run probe    # Electron 없이 수집기만 돌려 결과 JSON 확인
   ```
4. 고치고, `npm test` 가 통과하는지 확인합니다.
5. 커밋 후 Fork 에 push 하고 **Pull Request** 를 엽니다. PR 템플릿의 확인 항목을 채워 주세요.

화면을 바꾸었다면 `npm run shot` 으로 `docs/img/` 스크린샷을 새로 만들 수 있습니다(개발용, 이 컴퓨터의 실제 사용량이 그림에 들어가니 올리기 전에 확인).

## 폴더 구조

```
src/main.js            메인 프로세스: 트레이, 팝업 창, 15분 새로고침, 설정, --shot
src/collectors.js      수집기 모음(PATH 준비, CLI 실행, 파서, 색 단계)
src/preload.js         화면 ↔ 메인 연결(contextBridge)
src/renderer/          팝업 화면(index.html, app.js, style.css)과 트레이 그림(paint.html/js)
assets/logos/          회사 로고 SVG
scripts/probe.js       수집기만 실행해 JSON 출력
scripts/make-icon.js   build/icon.svg → icon.png (+ convert-icon.sh 로 icns·ico)
test/                  node:test 단위 테스트
docs/                  사용설명서와 스크린샷
```

## 새 AI 회사(수집기) 추가하는 법

모든 변경은 대부분 `src/collectors.js` 한 곳에서 합니다.

1. **파서 함수 만들기** — CLI 출력 → 창 배열. 창은 `mkWin(라벨, 분 단위 길이, 사용 %, 리셋 ISO)` 로 만듭니다(주간 창은 `minutes: 10080` 또는 라벨에 「주간」). 순수 함수로 두면 테스트하기 쉽습니다.
2. **`COMPANIES` 에 한 줄 추가** — `{ id, name, short, bin(실행 파일 이름), logo(파일명), mono(단색 로고면 true) }`.
3. **`RUNNERS` 에 같은 id 로 수집 함수 추가** — `async (bin, company) => makeItem(metaOf(company), windows)`. 실패하면 그냥 throw 하세요(앱이 「확인 불가」로 처리). 한도 %가 없는 도구는 `status: 'stats'` 항목을 돌려줍니다(오픈코드 참고).
4. **로고** — `assets/logos/` 에 SVG 를 넣습니다(`@lobehub/icons-static-svg` 권장). 어두운 배경에서 안 보이는 단색 로고는 `mono: true`.
5. **테스트** — `test/collectors.test.js` 에 파서 테스트를 더하고, 실제 출력 예시를 문자열로 넣습니다.
6. `npm run probe` 로 이 컴퓨터에서 실제로 되는지 확인합니다.

원칙: **토큰·키체인·비밀 파일은 읽지 않습니다.** 각 CLI 가 자기 로그인으로 처리하게 하고, 모델을 호출해 비용이 드는 명령은 쓰지 않습니다.

## 코드 규칙

- 주석과 화면 글자는 한글, 코드 이름은 영어.
- 수집 함수에는 타임아웃을 두고, 실패해도 앱 전체가 멈추지 않게 합니다.
- 의존성은 꼭 필요할 때만 추가합니다(런타임 의존성 없음이 현재 목표).
- 맥과 윈도우 양쪽에서 동작하도록 경로는 `path`, 실행 파일은 `findBin`/`run` 을 씁니다.
