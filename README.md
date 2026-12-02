# AI Usage Bar

AI 구독의 **주간 남은 사용량**을 맥 메뉴 막대와 윈도우 트레이에 보여 주는 작은 앱입니다.
*A tiny Electron app that shows your weekly remaining AI quota in the macOS menu bar / Windows tray.*

![menu bar](docs/img/menubar-light.png)
![menu bar dark](docs/img/menubar-dark.png)

<p><img src="docs/img/popup-glass.png" width="320"> <img src="docs/img/popup-light.png" width="320"></p>

📖 **[사용설명서 (한글) / User manual](docs/MANUAL.md)** · [기여하기](CONTRIBUTING.md)

## 지원 도구 / Supported tools

| 서비스 | 확인 방법 (각 도구의 CLI) | 보여 주는 것 |
|---|---|---|
| Claude Code | `claude -p /usage` | 5시간·주간 남은 % |
| Codex (ChatGPT) | `codex app-server` (실패하면 `~/.codex/sessions` 기록) | 5시간·주간 남은 % |
| Gemini / Antigravity | `agy -p /usage` | 제미나이 묶음, 클로드·GPT 묶음을 따로 |
| Kimi Code | `kimi web` 을 잠깐 띄워 사용량 조회 | 5시간·주간·월간 |
| OpenCode | `opencode stats` | 한도(%) 확인 방법이 없어 최근 7일 토큰·비용만 |

- 메인 숫자는 **가장 빠듯한 주간 창** 기준입니다(주간 창이 없으면 가장 긴 창).
  색: 남은 80% 이상 파랑 · 50% 이상 초록 · 20~49% 노랑 · 20% 미만 빨강.
- **미리 각 도구에 로그인해 두어야 합니다.** 이 앱은 로그인 정보를 다루지 않고, 각 CLI 가 자기 로그인으로 답합니다.
- 설치되지 않은 도구는 자동으로 숨기고, 확인에 실패하면 회색 「확인 불가」로 표시합니다. 설정에서 서비스별로 끌 수 있습니다.
- 15분마다, 그리고 창을 열 때 새로고침합니다.
- **자동 업데이트**: 새 버전이 나오면 GitHub Releases 에서 받아(받기만 하고 아무것도 보내지 않음) 팝업 위에 「새 버전 준비됨 — 다시 시작」 띠가 뜹니다. 설정에서 끌 수 있습니다.

## 설치 / Install

[Releases](../../releases) 에서 내려받으세요. 앱은 서명되어 있지 않아 처음 한 번 허용이 필요합니다.

**macOS**: `.dmg` 를 열어 Applications 로 옮긴 뒤, 앱을 **우클릭 → 열기** (「확인되지 않은 개발자」 경고에서 열기).
그래도 막히면 터미널에서:

```bash
xattr -cr "/Applications/AI Usage Bar.app"
```

**Windows**: `.exe` 를 실행하다 SmartScreen 이 뜨면 **추가 정보 → 실행**.

## 개인정보 / Privacy

아무것도 밖으로 보내지 않습니다. 앱 자체의 네트워크 통신이 없고, 토큰·키체인·비밀 파일을 읽지 않으며,
각 도구의 CLI 를 이 컴퓨터에서 실행해 답을 받을 뿐입니다. 설정은 내 컴퓨터의 사용자 폴더에만 저장됩니다.
*Nothing leaves your machine. The app makes no network calls of its own and never reads tokens or keychains; it only runs each tool's local CLI.*

## 개발 / Development

```bash
npm install
npm test          # 파서 단위 테스트
npm run probe     # Electron 없이 수집기만 실행해 JSON 출력
npm start         # 앱 실행
npm run shot      # 문서용 스크린샷을 docs/img 에 저장(개발용)
npm run pack      # 맥 앱 폴더 빌드(dist/)
npm run dist:mac  # dmg   |   npm run dist:win  # exe
```

릴리스: `git tag v0.1.0 && git push --tags` → GitHub Actions 가 dmg·exe 를 Release 에 첨부합니다.
로고는 [@lobehub/icons-static-svg](https://github.com/lobehub/lobe-icons) 를 사용합니다.

## 알려진 한계 / Known limits

- 윈도우는 실제 기기에서 시험하지 못했습니다(트레이 위치·acrylic 효과·`.cmd` 실행).
- 각 CLI 의 출력 형식이 바뀌면 해당 서비스가 「확인 불가」가 될 수 있습니다.

MIT License
