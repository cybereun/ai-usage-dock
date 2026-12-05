# v1.0.10 검증 기록

검증일: 2026-12-06 / Windows x64

## 원인과 수정

`agy usage --json` 실행은 사용량 조회 외에 CLI 자동 업데이트 검사도 수행한다. 기존 로그에서 15분 이내에는 `Last check was less than 15 minutes ago, skipping update (fast path)`로 건너뛰지만, 검사 주기가 지나면 `Spawned background update process with PID ...`가 남는 것을 확인했다. 따라서 짧은 간격의 수동 반복 조회 검증은 이 실행 경로를 재현하지 못했다.

조회용 작업자를 시작할 때만 `AGY_CLI_DISABLE_AUTO_UPDATE=true`를 전달해 별도 업데이트 프로세스 생성 경로를 차단했다. 사용자 계정의 전역 환경이나 Antigravity 설치·로그인은 변경하지 않는다. 일반 콘솔 생성을 방지하는 ConPTY도 유지한다.

## 검증

- `npm test`: 15개 통과. 조회·구형 CLI 대체 조회·작업자 복구 경로 모두 업데이트 비활성화 환경을 전달하는지 검증.
- `npm run test:launcher`: ConPTY에서 CLI와 자식의 동일 콘솔 상속 및 비표시 상태, 추가 일반 콘솔 할당 차단 확인. 네이티브 실행기를 통과한 CLI에 업데이트 비활성화 환경이 전달됨을 확인.
- 실제 전체 계정 조회 2회 성공. 작업자 PID 28352 유지.
- 해당 두 실행의 실제 CLI 로그 `cli-20261206_004016.log`, `cli-20261206_004024.log`에서 `Auto-update disabled via environment variable AGY_CLI_DISABLE_AUTO_UPDATE` 확인. 해당 실행에 별도 업데이트 프로세스 생성 로그 없음.
- 실제 설치본 버전 1.0.10에서 전체 조회 및 반복 갱신 성공. 설치 전후 저장 파일 1,353개 SHA-256 동일 확인.
- 휴대용 ZIP 무결성 검사 및 별도 폴더 실제 실행·Antigravity 조회 성공.
