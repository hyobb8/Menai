# AGENTS.md

이 저장소에서 작업하는 AI 에이전트는 아래 규칙을 반드시 따릅니다.

## 1. 이 환경에서 Windows / Tauri 빌드 금지

- AI Studio(및 스왑 없는 저메모리 Linux 컨테이너, 4 GiB RAM)는 `/`, `/tmp`, `/root`가 모두 RAM 기반(`overlayfs`/`tmpfs`)이므로 **Rust/Tauri Windows 빌드가 불가능**합니다.
- 빌드나 도구 설치를 시도하면 메모리 고갈(OOM)·응답 없음으로 실패하고 토큰과 시간만 낭비하므로 **절대 시도하지 마세요.**
  - 금지: `cargo build`, `cargo check`, `cargo-xwin`, `tauri build`, `rustup` 설치, `xwin` SDK 다운로드, `node scripts/build-menai.mjs --stage=all|portable|nsis|setup-sdk`
  - 예외: 충분한 RAM·디스크가 있는 네이티브 Windows(`win32`) 호스트 또는 GitHub Actions 러너.
- **이 환경에서 수행할 검증**: 웹 포털·`menai-app` 코드 수정, `compile_applet`, `lint_applet`, 단위 테스트(`npx --yes tsx --test src/utils/*.test.ts`), `node scripts/build-menai.mjs --check-env`·`--stage=manifest`.
- **실제 `.exe` 빌드/배포**: `menai-app`이나 배포 워크플로우를 수정한 뒤에는 로컬 빌드를 시도하지 말고, 사용자에게 **GitHub Push → Actions(`Build Menai Windows Releases`) 실행**을 안내하세요. (컨테이너에는 원격 Push 권한이 없으며, 사용자가 AI Studio의 Push 버튼을 사용합니다.)

## 2. 릴리즈 노트 기록 규칙 (`RELEASE_NOTES.md`)

- 사용자가 체감하는 변경(기능 추가, 버그 수정, UI·동작 개선, 배포/설치 변경)을 작업할 때마다 루트의 `RELEASE_NOTES.md`에 **한국어 불릿(`- ...`)**으로 간결하게 기록합니다.
- 단순 내부 리팩터링, 테스트만 수정, 사용자와 무관한 문서 오타 수정은 생략합니다.
- **중복 정보 금지**: 버전 제목(`Menai YYYYMMDD-N`), 파일 크기, SHA-256 체크섬 표는 GitHub Releases가 자동 표시하므로 본문에 넣지 않습니다.
- **이전 내역 정리**: `RELEASE_NOTES.md` 내용이 이미 최신 GitHub Release(`https://github.com/hyobb8/Menai/releases`)에 게시되었다면 이전 항목을 지우고 이번 변경 내역만 적습니다. 아직 빌드·배포 전이라면 기존 항목 아래에 이어서 추가합니다.
- **자동 반영 순서**: Actions `notes` 입력(또는 `--notes` 인자) → `RELEASE_NOTES.md` → 기본 문구(`Windows x64 빌드 업데이트`).

## 3. 주요 파일

- `.github/workflows/build-windows.yml` — `windows-latest` 빌드 및 GitHub Releases 자동 게시
- `scripts/build-menai.mjs` — 빌드·패키징·매니페스트 생성 스크립트
- `RELEASE_NOTES.md` — 다음 릴리즈 본문 원본
- `menai-app/BUILD_GUIDE.md` — 컨테이너 메모리 제약 및 CI 분리 배경
