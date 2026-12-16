# Menai 추후 기능 추가 메모

## 1. [구현 완료: 20261127-1] 썸네일 없는 미디어 확장자별 앱 아이콘 코너 뱃지 표시

### 구현 결과 (`20261127-1`)
- `scripts/generate-ext-icons.mjs`: 새 Menai 아이콘(`src-tauri/icons/icon.png` / `icon.ico`)을 기반으로 18개 지원 확장자(`jpg`, `jpeg`, `png`, `gif`, `webp`, `bmp`, `avif`, `svg`, `ico`, `mp4`, `webm`, `mkv`, `ts`, `mp3`, `wav`, `ogg`, `flac`, `m4a`)용 다중 해상도 `.ico`(256/64/48/32/24/16px)를 `src-tauri/icons/ext/`에 생성.
- `src-tauri/tauri.conf.json`: `bundle.resources`로 `icons/ext/*.ico -> ext-icons/` 번들링 및 18개 개별 확장자 ProgID(`Menai.<ext>`) 분리.
- `src-tauri/nsis/hooks.nsh`: 각 확장자 ProgID의 `DefaultIcon`을 `$INSTDIR\ext-icons\<ext>.ico,0`으로 연결하고 `"TypeOverlay" ""`를 설정해 썸네일이 있는 파일은 깔끔하게 썸네일만 표시, 썸네일이 없는 파일만 코너 뱃지 아이콘이 표시되도록 구성. 더불어 `shell\open` 텍스트(`Open with Menai`) 및 ProgID 설명(`Menai ... file`)을 정리해 Windows 기본 `열기` 및 네이티브 파일 유형 이름 표시.

