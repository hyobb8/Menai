# Menai Windows 빌드 문제 해결 및 저메모리·외부 빌드 대책

> **중요 (AI Studio 작업 시)**: 4 GiB RAM / 0 B Swap 컨테이너에서는 경량 옵션을 적용해도 Rust/Tauri Windows 크로스 빌드가 OOM으로 실패합니다. **이 환경에서 빌드를 시도하지 말고** `.github/workflows/build-windows.yml`(GitHub Actions)에서 빌드하세요. (세부 규칙: 루트 `AGENTS.md`)

컨테이너 기반 Windows x64 크로스 컴파일(`cargo-xwin` + Tauri v2 + NSIS) 환경에서 발생한 **컨테이너 메모리 고갈(OOM) / 응답 없음 / 할당량 초과**의 근본 원인과 해결책을 정리한 문서입니다.

---

## 1. 핵심 원인 분석 (왜 최근 빌드가 계속 실패했는가?)

| 항목 | 실측 환경 제약 | 실패 원인 |
|---|---|---|
| **총 메모리 / 스왑** | **4.0 GiB RAM / 0 B Swap** | 하드 상한 4 GiB, 스왑 없음 |
| **파일시스템 구조** | **RAM 기반 overlayfs (tmpfs)** | `/`, `/root`, `/tmp`, `/usr`에 저장되는 **모든 파일이 RAM을 1:1 점유** |
| **기본 점유량** | 워크스페이스 + dev 서버 ≈ **590 MiB** | `public/downloads`(68 MiB), `node_modules`(193 MiB) 등 상주 |
| **도구/SDK 용량** | 기본 설치 시 **~2.5 GiB** | `rustup` 기본 프로필(`rust-docs` ~600 MiB), `apt` 캐시, `xwin`의 `dl/`(~500 MiB) + 비사용 아키텍처/WinRT 헤더(~900 MiB) |
| **Rust 빌드 피크** | `target` + `rustc`×4 + ThinLTO ≈ **2.0+ GiB** | `CARGO_BUILD_JOBS=4`, `lto="thin"`, `image` 기본 피처(`rav1e`/`rayon` 등)까지 합산 시 **총합 5 GiB 초과 → 즉시 OOM/먹통** |

---

## 2. 적용된 구조적 대책 (2트랙 전략)

### 트랙 A. 근본 대책: 네이티브 Windows CI 분리 (`.github/workflows/build-windows.yml`)
- **이유**: 이 컨테이너는 웹 프리뷰용 **4 GiB RAM-only 샌드박스**이므로, 컨테이너가 재시작될 때마다 Windows SDK와 Rust 크레이트를 다시 받는 것 자체가 시간·할당량·메모리를 가장 크게 소모합니다.
- **해결**:
  - `.github/workflows/build-windows.yml`이 추가되었습니다 (`windows-latest` 러너: 16 GB RAM, 실제 디스크, MSVC·Windows SDK 기본 탑재, `Swatinem/rust-cache@v2`).
  - `scripts/build-menai.mjs`가 이제 `process.platform === 'win32'`를 자동 감지해 Windows 호스트에서도 동일하게 `setup.exe` / `portable.zip` / `portable.exe` + `releaseManifest.json`을 생성합니다.
  - AI Studio에서는 코드 수정·웹 미리보기·단위 테스트만 수행하고, `.exe` 빌드는 GitHub Actions 또는 로컬 Windows PC에서 실행하면 **AI 할당량 0, OOM 0**으로 2~3분 내 빌드가 완료됩니다.

---

### 트랙 B. 컨테이너 내부 빌드 경량화 (`scripts/build-menai.mjs` + `Cargo.toml`)
컨테이너 안에서 직접 `.exe`를 빌드해야 할 때 4 GiB 한도를 넘지 않도록 다음 최적화를 적용했습니다:

1. **`image` 크레이트 불필요 코덱 제거 (`menai-app/src-tauri/Cargo.toml`)**
   - `default-features = false`, `features = ["png", "jpeg", "webp", "bmp", "gif", "ico"]`로 제한해 `rav1e`, `ravif`, `rayon`, `exr`, `tiff`, `moxcms` 등 수십 개 대형 크레이트 컴파일을 제거했습니다.
2. **저메모리 컨테이너 자동 감지 (`scripts/build-menai.mjs` + `scripts/buildBudget.mjs`)**
   - 총 RAM 6 GiB 이하 + 스왑 없음 환경 감지 시 자동으로 아래 Cargo 설정을 주입합니다:
     - `CARGO_BUILD_JOBS=1` (가용 RAM < 2.2 GiB) 또는 `2` (기존 `4` → `rustc` 동시 피크 RSS 절반 이하로 축소)
     - `CARGO_INCREMENTAL=0`
     - `CARGO_PROFILE_RELEASE_LTO=false` + `CARGO_PROFILE_RELEASE_CODEGEN_UNITS=4` (ThinLTO `.rlib` 비트코드 2배 팽창 및 `lld-link` 피크 메모리 방지)
   - 빌드 시작 전 가용 RAM이 기준 미달이면(Rust 빌드 `< 900 MiB`, SDK 셋업 `< 850 MiB`) 컨테이너가 멈추기 전에 즉시 진단 에러를 출력합니다.
3. **초경량 도구 및 SDK 설치 규칙**
   - `apt`: `--no-install-recommends` 사용 후 즉시 캐시 삭제
     ```bash
     apt-get update && apt-get install -y --no-install-recommends clang lld llvm nsis msitools ca-certificates curl && apt-get clean && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb
     ```
   - `rustup`: 반드시 `--profile minimal` 사용 (`rust-docs` ~600 MiB 제외)
     ```bash
     curl https://sh.rustup.rs -sSf | sh -s -- -y --profile minimal --default-toolchain stable --target x86_64-pc-windows-msvc
     ```
   - `xwin` SDK 셋업 및 즉시 다이어트:
     ```bash
     node scripts/build-menai.mjs --stage=setup-sdk
     ```
     `x86_64` 전용으로 받은 뒤 `dl/` 원본 `.msi`/`.cab`, `x86`/`arm`/`arm64`, `*.pdb`, `winrt`/`cppwinrt` 헤더를 즉시 삭제해 `xwin` 캐시를 **~1.5 GB → ~250 MB 수준**으로 줄입니다.

---

## 3. 표준 컨테이너 빌드 순서 (단계별 실행)

```bash
# 0. 현재 컨테이너 메모리/캐시 예산 점검
node scripts/build-menai.mjs --check-env

# 1. (캐시가 비었을 때만) 경량 SDK 셋업
node scripts/build-menai.mjs --stage=setup-sdk

# 2. Portable 빌드 + ZIP 생성
node scripts/build-menai.mjs --stage=portable --notes="변경 요약"

# 3. NSIS 인스톨러 빌드
node scripts/build-menai.mjs --stage=nsis --version=YYYYMMDD-N

# 4. 매니페스트 갱신 + 빌드 임시 산출물(/tmp/menai-target) 정리로 RAM 회수
node scripts/build-menai.mjs --stage=manifest --version=YYYYMMDD-N --notes="변경 요약" --clean-target
```

> **주의**:
> - `public/downloads/` 파일은 모두 RAM을 점유하므로, 구버전이 누적되면(현재 68 MiB) 오래된 버전 아카이브를 정리해 여유 메모리를 확보하는 것이 좋습니다.
> - `menai-app/src-tauri/target/` 내부에 구형 산출물이 남지 않도록 `node scripts/build-menai.mjs --stage=prune-cache`로 수시 정리할 수 있습니다.
