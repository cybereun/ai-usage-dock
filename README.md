# AI 사용량 (AI Usage Dock)

Claude · Codex · Antigravity 같은 AI 서비스의 **5시간 · 주간 사용량**을 한눈에 보여주는 Windows 데스크톱 위젯입니다.
평소엔 숨어 있다가, 화면 맨 위 가운데나 작업표시줄 시계에 마우스를 대면 독(Dock)처럼 나타납니다.

[![Release](https://img.shields.io/github/v/release/cybereun/ai-usage-dock?style=flat-square)](https://github.com/cybereun/ai-usage-dock/releases)
[![Downloads](https://img.shields.io/github/downloads/cybereun/ai-usage-dock/total?style=flat-square)](https://github.com/cybereun/ai-usage-dock/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows)](https://github.com/cybereun/ai-usage-dock/releases)
[![Electron](https://img.shields.io/badge/Electron-33-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Last commit](https://img.shields.io/github/last-commit/cybereun/ai-usage-dock?style=flat-square)](https://github.com/cybereun/ai-usage-dock/commits/main)
[![Repo size](https://img.shields.io/github/repo-size/cybereun/ai-usage-dock?style=flat-square)](https://github.com/cybereun/ai-usage-dock)
[![Maintained](https://img.shields.io/badge/maintained-yes-brightgreen?style=flat-square)](https://github.com/cybereun/ai-usage-dock/graphs/commit-activity)

<p align="center"><img src="docs/screenshot.png" alt="AI 사용량 위젯 실제 화면" width="720"></p>

## 주요 특징

- **독처럼 나타나는 위젯** — 화면 맨 위 가운데 또는 작업표시줄 시계(오른쪽 아래)에 마우스를 대면 슬라이드로 나타나고, 마우스가 떠나면 자동으로 접힙니다.
- **여러 계정 동시 표시** — 같은 AI라도 계정이 3개면 3개 모두 카드로 보여줍니다. 계정마다 로그인이 따로 저장됩니다.
- **원형 게이지** — 5시간 / 주간 사용량을 게이지로 표시하고, 60% 이상 주황, 80% 이상 빨강으로 경고합니다. 초기화까지 남은 시간도 함께 보여줍니다.
- **조용한 백그라운드 읽기** — 사용량을 읽을 때 창이나 터미널이 화면에 나타나지 않습니다.
- **자동 갱신** — 기본 10분마다 갱신합니다(설정에서 변경). 위젯을 열 때 오래된 값이면 바로 새로 읽습니다.
- **밝고 미니멀한 UI** — 흰 카드 중심의 깔끔한 디자인.
- **새 버전 알림** — 새 릴리즈가 나오면 위젯과 설정 창에 알려 줍니다.
- **수동 입력 지원** — 사용량 화면이 없는 서비스(Gemini, Grok 등)는 5시간·주간 %를 직접 입력할 수 있습니다.
- **가볍게 동작** — 별도 서버 없이 내 PC에서만 동작합니다.

### 지원 서비스

| 서비스 | 읽는 방식 | 비고 |
| --- | --- | --- |
| Claude | 자동 (Chrome 로그인) | 사용량 설정 화면을 읽음 |
| Codex (ChatGPT) | 자동 (Chrome 로그인) | `chatgpt.com/settings/usage?tab=overview` · 계정별 프로필 유지 |
| Antigravity | 자동 (`agy` CLI) | 최신 한도 그룹과 포함 모델을 자동 반영 |
| Gemini · Grok · 기타 | 수동 입력 | 사용량 화면 주소를 알면 자동 읽기로 전환 가능 |

## 설치

[Releases](https://github.com/cybereun/ai-usage-dock/releases) 에서 받습니다.

- **`AI-Usage-Dock-Setup-v*.exe`** — 설치용. 더블클릭하면 설치 후 바탕화면 · 시작 메뉴에 바로가기가 만들어집니다.
- **`AI-Usage-Dock-v*-win-x64.zip`** — 휴대용. 압축을 풀고 `AI 사용량.exe` 를 실행합니다.

> 계정 읽기에는 **Chrome 또는 Edge** 가 필요합니다.

## 사용법

1. 앱을 실행하면 설정 창이 열립니다. **＋ 계정 추가**에서 서비스를 고르고 별명을 입력해 추가합니다.
2. **Claude / Codex**: 계정 옆 **[로그인]** 을 누르면 Chrome 창이 열립니다. 로그인하면 사용량을 읽고 **창이 자동으로 닫힙니다.** (구글 로그인도 가능)
3. **Antigravity**: 추가하면 `agy usage --json` 으로 자동으로 읽습니다. (`agy` CLI 가 설치·로그인되어 있어야 함. 구버전 CLI 는 `/usage` 로 대체 조회.) 서비스에서 모델 그룹을 바꾸면 카드를 갱신하고, 각 카드에 현재 포함된 모델을 표시합니다.
4. **Gemini · Grok 등**: 수동 입력 칸에 5시간 / 주간 % 를 적습니다.
5. 화면 맨 위 가운데, 또는 작업표시줄 시계에 마우스를 대면 위젯이 나타납니다.

| 동작 | 방법 |
| --- | --- |
| 위젯 바로 보기 | `Ctrl + Alt + U` 또는 트레이 아이콘 클릭 |
| 설정 열기 | 위젯의 ⚙ 버튼, 트레이 아이콘 더블클릭 |
| 새로고침 | 위젯의 ⟳ 버튼 |
| 로그인 다시 하기 | 카드의 "로그인 필요" 표시를 클릭 |

설정에서 위/시계 트리거 켜기·끄기, 자동 갱신 주기, 윈도우 시작 시 자동 실행을 바꿀 수 있습니다.

### 알아두면 좋은 점

- 사용량은 서비스 화면의 글자를 읽는 방식이라, 서비스가 화면을 바꾸면 읽지 못할 수 있습니다. 그때는 수동 입력으로 바꿔 쓰세요.
- 자동 갱신은 별도 숨김 데스크톱에서 실행합니다. 로그인 버튼을 누른 경우에만 로그인 창을 표시합니다. 숨김 실행기가 없으면 자동 조회를 중단하고 앱 안에 오류를 표시합니다.
- 다른 PC에서는 계정마다 로그인을 한 번 다시 해야 합니다.
- **업그레이드**: 실행 중인 앱을 종료하고 설치본을 실행하세요. 기본 설치 위치는 `%LOCALAPPDATA%\Programs\AI-Usage-Dock` 이며, 기존 `data` 폴더의 계정·로그인을 유지합니다. 휴대용은 기존 폴더에 덮어 쓰고 `data` 폴더를 보존하세요. 다른 폴더에서 실행하면 별도의 데이터를 사용합니다.
- Codex 표시는 서비스의 공유 플랜 한도입니다. 사용량 화면에 안내된 Codex · Work 등과 한도를 공유할 수 있습니다. Antigravity 는 모델별 개별 한도가 아닌 **그룹 공유 한도**입니다.

## 개발

```bash
git clone https://github.com/cybereun/ai-usage-dock.git
cd ai-usage-dock
npm ci
npm start
npm test
npm run test:launcher
npm run build
```

Windows 에서 빌드하면 `dist/` 에 설치 EXE 와 휴대용 ZIP 이 생성됩니다. Electron 설치 스크립트가 차단된 환경에서는 `node node_modules/electron/install.js` 를 실행한 후 빌드합니다.

실제 로그인 프로필로 조회를 검증하려면 앱을 종료한 뒤 PowerShell 에서 다음을 실행합니다. 계정 파일을 저장하거나 로그인 정보를 출력하지 않고, 실제 조회를 두 차례 수행합니다.

```powershell
$env:AIUD_TEST_DATA = "$env:LOCALAPPDATA\Programs\AI-Usage-Dock\data"
node tests/live-readers.cjs
```

```
src/
├─ main.js        # 메인 프로세스: 트리거 감지, 사용량 읽기(Chrome CDP / agy), 트레이, IPC
├─ preload.js     # 렌더러 ↔ 메인 브리지
├─ widget.html    # 독 위젯 UI
├─ settings.html  # 설정 · 계정 관리 UI
└─ icon.png/.ico  # 앱 아이콘
tools/make-icon.ps1   # 아이콘 생성 + exe 아이콘 교체
```

## 릴리즈 히스토리

### v1.0.12 — 2026-12-20
- 계정을 삭제하면 그 계정의 로그인 폴더도 함께 삭제
- 삭제 도중 앱이 종료되면 다음 실행에서 이어서 정리하며, 다른 계정의 로그인 정보는 유지

### v1.0.11 — 2026-12-20
- 전원이 갑자기 꺼지거나 강제 재부팅된 뒤 추가한 계정이 모두 사라지던 문제 수정
- 계정 파일을 임시 파일에 쓰고 디스크 기록을 확인한 뒤 교체하며, 같은 내용의 백업(`data.json.bak`)을 함께 유지
- 계정 파일이 손상되면 백업에서 자동 복구하고, 손상된 파일은 덮어쓰지 않고 따로 보관

### v1.0.10 — 2026-12-06
- 사용량 조회 중 `agy`가 15분마다 별도 자동 업데이트 프로세스를 실행하던 부수 동작 차단
- 조회용 작업자에만 `AGY_CLI_DISABLE_AUTO_UPDATE=true`를 전달하며, 재연결·구형 CLI 대체 조회에도 유지
- 실제 CLI 로그에서 자동 업데이트 비활성화를 확인하고 콘솔 상속 환경 전달 검증 추가
- ConPTY 실행과 기존 계정·로그인 데이터 보존 유지

### v1.0.9 — 2026-12-06 (v1.0.10에 통합)
- Antigravity CLI와 하위 콘솔 프로그램을 화면 표시 기능이 없는 Windows 가상 콘솔(ConPTY)에 연결
- 부모 프로세스만 숨기는 방식에서 벗어나, 하위 프로그램이 같은 비표시 콘솔을 상속하도록 수정
- 브라우저 복구용 PowerShell도 가상 콘솔에서만 실행
- 하위 프로세스의 콘솔 상속과 일반 콘솔 추가 생성 차단을 실제 Windows 프로그램으로 검증
- ConPTY를 사용할 수 없으면 표시 가능한 콘솔로 대체하지 않고 읽기 오류로 안내 (Windows 10 1809 이상)

### v1.0.8 — 2026-12-05
- Antigravity 조회 실행기를 상시 백그라운드 작업자로 전환해 갱신 때 실행기를 새로 띄우지 않도록 수정
- 사용량은 숨김 작업자에게 표준입출력으로 요청하고, CLI 출력은 내부에서 수집해 앱으로 전달
- 작업자가 종료되면 다음 조회에서 복구하고, 앱 종료 시 입력 파이프 종료로 함께 종료
- Chrome 연결의 WebSocket keepalive 처리 및 숨김 브라우저의 최소화·백그라운드 정지 대응 개선

### v1.0.7 — 2026-12-05
- 리로드 시 입력을 방해할 수 있는 Chrome·CLI·PowerShell 직접 실행 대체 경로 제거
- 조회 실행기의 스레드와 CLI 하위 프로세스까지 전용 숨김 데스크톱에 격리
- 숨김 실행기를 사용할 수 없으면 외부 창을 띄우지 않고 앱 안에 오류 표시
- GUI 실행기 빌드 자동화 및 실제 콘솔·하위 프로세스 격리 검증 추가
- 설치 업그레이드 때 기존 `data` 폴더를 별도로 보존·복원하고 제거기에서도 계정 데이터를 유지하도록 수정

### v1.0.6 — 2026-12-05
- Codex 의 새 사용량 주소로 기존 계정을 자동 전환하고, 남은 비율과 주간 초기화 날짜(일·시간)를 정확히 표시
- 조회 후 숨김 Chrome 을 항상 정리해 다음 갱신이 연결 실패로 이어지는 문제 수정
- 조회 오류가 발생해도 로딩·잠금 상태를 해제해 재조회 가능, 로그인 중 중복 조회 방지
- Antigravity 의 `agy usage --json` 지원 및 구버전 CLI 호환 조회
- 사라진 모델 그룹을 정리하고 새 그룹·최신 포함 모델을 자동 반영, 없는 한도는 `해당 없음`으로 표시
- 설치 EXE·휴대용 ZIP 을 동일한 소스에서 재현 가능하게 빌드하고 회귀 테스트 추가

### v1.0.5 — 2026-11-03
- 사용량을 읽을 때 터미널 창과 Chrome 작업표시줄 깜빡임이 전혀 보이지 않도록 개선 (보이지 않는 별도 화면에서 실행)

### v1.0.4 — 2026-10-17
- 읽기용 Chrome 이 쌓던 캐시·임시 파일을 자동으로 정리 (로그인 폴더가 수 GB 로 커지던 문제 해결)
- 설치 위치를 옮기면 계정·로그인이 비어 보이던 점 안내 (README 업그레이드 안내 추가)

### v1.0.3 — 2026-10-17
- 새 버전 알림 추가 (하루 2번 GitHub 릴리즈 확인, 위젯·설정 창에 안내)
- 모니터 배율이 달라도 독 창이 틀어지지 않도록 수정 (멀티 모니터)
- 설치 프로그램 폴더 풀기 오류 수정

### v1.0.2 — 2026-10-17
- Antigravity 새 모델 그룹(예: Gemini 4 Argon)을 CLI 에서 감지해 카드를 자동 추가
- 5시간 한도가 없는 그룹(주간 한도만 있는 모델)을 올바르게 표시

### v1.0.1 — 2026-10-12
- 독이 오래 켜 둔 뒤 나타나지 않던 문제 수정 (자동 복구 감시 추가, 절전·모니터 변경 후에도 유지)
- 사용량을 읽을 때 Chrome 창이 작업표시줄에 깜빡이던 문제 개선 (창을 숨겨서 읽음)
- 기본 갱신 주기 3분 → 10분
- 다른 PC 설치 안정성 개선 (쓰기 불가 폴더 대비)

### v1.0.0 — 2026-10-11
- 첫 정식 릴리즈
- 화면 상단 가운데 / 작업표시줄 시계 호버로 나타나는 독 위젯
- Claude · Codex 자동 읽기 (Chrome 로그인, 로그인 완료 시 창 자동 닫힘)
- Antigravity `agy /usage` 자동 읽기 (Gemini / Claude·GPT 모델 2개 카드)
- Gemini · Grok · 기타 수동 입력, 같은 서비스 다중 계정
- 밝고 미니멀한 UI, 원형 게이지, 사용량 경고 색상
- 설치용 단일 exe 및 휴대용 zip 제공

## 개발자

**Lebi_cybereun** — [github.com/cybereun](https://github.com/cybereun)
