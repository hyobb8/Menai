# Menai

Windows x64용 경량 통합 미디어 뷰어입니다. 이미지, 움직이는 GIF, 동영상, 음악 파일을 하나의 앱에서 빠르게 열고 탐색할 수 있습니다.

## 다운로드

[GitHub Releases](https://github.com/hyobb8/Menai/releases)에서 최신 빌드를 받을 수 있습니다.

- **Setup (`*_setup.exe`)** — 설치형 (파일 연결 및 확장자별 아이콘 포함)
- **Portable (`*_portable.zip` / `*_portable.exe`)** — 설치 없이 바로 실행

## 주요 기능

- **빠른 실행 및 탐색기 정렬 동기화** — 선택한 파일을 즉시 열고, 열려 있는 Windows 탐색기의 현재 정렬 순서를 따라 이전/다음 파일로 이동합니다.
- **이미지 · GIF** — 확대/축소, 회전·반전(EXIF/PNG 메타데이터·날짜 유지 원본 저장), 움직이는 GIF 일시정지·프레임 이동·배속 제어를 지원합니다.
- **동영상** — `SRT`, `ASS`, `SSA`, `VTT`, `SMI` 자막 자동 로드 및 싱크 조절, 배속·피치 변환, 1프레임 이동, PIP 모드, 재생 중 절전 방지를 지원합니다.
- **오디오** — `.lrc`·내장 가사 패널, 메타데이터·앨범아트 자동 로드, 실시간 키(Key) 변환, 비주얼라이저, 하드웨어 미디어키(SMTC)를 지원합니다.
- **파일 제어** — 폴더에서 보기, 이름 변경, 휴지통 삭제, 이미지·프레임·앨범아트 복사 등을 제공합니다.

## 지원 형식

| 분류 | 확장자 |
| --- | --- |
| 이미지 | `.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`, `.bmp`, `.avif`, `.svg`, `.ico` |
| 동영상 | `.mp4`, `.webm`, `.mkv`, `.ts` |
| 오디오 | `.mp3`, `.wav`, `.ogg`, `.flac`, `.m4a` |

## 기본 단축키

| 키 | 동작 |
| --- | --- |
| `←` / `→` | 이전 / 다음 파일 |
| `Space` | 재생 / 일시정지 |
| `Wheel` / `Enter` | 확대·축소 / 화면 맞춤·100% 전환 |
| `[` / `]` | 1프레임 뒤로 / 앞으로 (동영상·GIF) |
| `Tab` | 파일 정보 및 메타데이터 패널 |
| `F` / `F1` | 전체화면 / 설정 및 단축키 안내 |

## 개발 및 빌드

- **데스크톱 앱 (`menai-app/`)**: Tauri v2, React, Rust
- **Windows 배포 빌드**: GitHub Actions(`Build Menai Windows Releases`)에서 `setup.exe`, `portable.zip`, `portable.exe`를 빌드해 Releases에 게시합니다.
- **웹 포털/미리보기 (루트)**: `npm install` 후 `npm run dev` / `npm run build`
