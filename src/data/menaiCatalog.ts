import type { MediaFormatItem, ShortcutItem } from '../utils/releaseUtils';

export interface CapabilityItem {
  number: string;
  title: string;
  summary: string;
  detail: string;
}

export const CAPABILITIES: CapabilityItem[] = [
  {
    number: '01',
    title: '즉시 실행 뷰어 & 탐색기 정렬 실시간 동기화',
    summary: '선택한 미디어를 폴더 스캔 대기 없이 즉시 열고, 열려 있는 Windows 탐색기(IShellWindows/IFolderView)의 현재 정렬 기준(이름·유형·크기·수정한 날짜·오름/내림차순)을 그대로 가져와 순회합니다.',
    detail: '기본 ←/→ 화살표로 파일 전환을 유지하면서 Ctrl/Shift/Ctrl+Shift 화살표로 맞춤 초 단위 재생 탐색을 분리했고, [ / ] 1프레임 이동과 하드웨어 미디어키(SMTC) 및 재생 중 절전 방지(SetThreadExecutionState)를 지원합니다.',
  },
  {
    number: '02',
    title: '자막(SRT·ASS·VTT·SMI) · LRC 가사 · GIF 제어',
    summary: '동영상 자막 자동 로드 및 드래그·싱크 조절(, / .)과 설정 커스터마이징, 음원 .lrc 가사 좌우 분할 패널, WebCodecs 기반 움직이는 GIF 일시정지·프레임 이동·배속 제어를 제공합니다.',
    detail: '반복(없음/하나 반복/전체 반복)과 셔플은 사진 파일을 자동으로 건너뛰며 재생 시간 있는 영상·음원 간에만 동작합니다.',
  },
  {
    number: '03',
    title: '회전·반전 원본 저장 & 더 보기 ··· 파일 제어',
    summary: '사진·영상 실시간 90° 회전과 좌우/상하 반전을 지원하며, 사진은 EXIF/메타데이터와 수정한 날짜를 그대로 유지한 채 방향을 파일에 저장합니다.',
    detail: '하단 우측 ··· 메뉴에서 "폴더에서 보기"(탐색기에서 해당 파일 포커싱) 및 파일명·경로·순수 픽셀 복사(이미지·프레임·앨범아트)를 바로 실행하며, Taildrive/WebDAV 드라이브 삭제 시 미디어 핸들을 먼저 해제하고 영구 삭제 확인을 제공합니다.',
  },
  {
    number: '04',
    title: '배속·피치 변환 & Rust 메타데이터 추출',
    summary: 'SoundTouch 기반 -6 ~ +6 실시간 키 변환과 0.1x ~ 3.0x 배속 제어를 유지하면서 lofty·kamadak-exif로 태그·커버아트·내장 가사·EXIF를 비동기 파싱합니다.',
    detail: '대용량 파일은 초기 로딩 지연을 막기 위해 자동 파싱을 건너뛰고 Tab 메타데이터 패널에서 수동으로 불러올 수 있습니다.',
  },
];

export const MEDIA_FORMATS: MediaFormatItem[] = [
  { ext: '.jpg / .jpeg', category: 'image', categoryLabel: '이미지', notes: 'EXIF 메타·수정일 유지 무손실 방향 저장 및 픽셀 복사' },
  { ext: '.png', category: 'image', categoryLabel: '이미지', notes: 'PNG 청크(tEXt/iTXt/ICC)·날짜 유지 방향 저장 및 복사' },
  { ext: '.gif', category: 'image', categoryLabel: '이미지', notes: '일시정지·1프레임 탐색·배속 제어 및 현재 프레임 복사' },
  { ext: '.webp / .bmp', category: 'image', categoryLabel: '이미지', notes: '실시간 회전·반전, 원본 저장 및 미니맵 이동' },
  { ext: '.avif / .svg / .ico', category: 'image', categoryLabel: '이미지', notes: '확장 이미지 포맷 즉시 뷰잉·확대·픽셀 복사' },
  { ext: '.mp4 / .mkv', category: 'video', categoryLabel: '동영상', notes: 'SRT·ASS·VTT·SMI 자막 싱크, 1프레임 탐색, 프레임 PNG 저장' },
  { ext: '.webm / .ts', category: 'video', categoryLabel: '동영상', notes: '배속·피치 조절, 실시간 회전/반전, PIP·절전 방지' },
  { ext: '.mp3 / .flac', category: 'audio', categoryLabel: '오디오', notes: '.lrc·내장 가사 좌우 패널, 앨범아트 복사, SMTC 미디어키' },
  { ext: '.wav / .ogg / .m4a', category: 'audio', categoryLabel: '오디오', notes: '비주얼라이저, 실시간 키(Key) 변환, 반복·셔플 순회' },
];

export const SHORTCUTS: ShortcutItem[] = [
  { keys: ['F1'], label: '설정(탐색 단위·자막 스타일) 및 단축키 모달', category: 'common', categoryLabel: '공통' },
  { keys: ['Tab'], label: '파일 정보 및 메타데이터 패널 토글', category: 'common', categoryLabel: '공통' },
  { keys: ['F'], label: '몰입형 전체화면 전환', category: 'common', categoryLabel: '공통' },
  { keys: ['Alt', 'Enter'], label: '창 최대화 / 복원', category: 'common', categoryLabel: '공통' },
  { keys: ['←', '→'], label: '같은 폴더 이전 / 다음 미디어 즉시 전환', category: 'common', categoryLabel: '공통' },
  { keys: ['F2'], label: '현재 파일 이름 변경', category: 'common', categoryLabel: '공통' },
  { keys: ['Ctrl', 'C'], label: '파일 및 이미지 픽셀(프레임) 동시 복사', category: 'common', categoryLabel: '공통' },
  { keys: ['Delete'], label: '휴지통으로 이동', category: 'common', categoryLabel: '공통' },
  { keys: ['Esc'], label: '앱 종료', category: 'common', categoryLabel: '공통' },
  { keys: ['Enter'], label: '화면 맞춤 / 100% 원본 배율 토글', category: 'visual', categoryLabel: '이미지 / 동영상 / GIF' },
  { keys: ['Wheel'], label: '커서 기준 확대 / 축소 (최대 5000%)', category: 'visual', categoryLabel: '이미지 / 동영상 / GIF' },
  { keys: ['[', ']'], label: '1프레임 뒤로 / 앞으로 탐색', note: '동영상 · 움직이는 GIF 지원', category: 'visual', categoryLabel: '이미지 / 동영상 / GIF' },
  { keys: ['Space'], label: '재생 / 일시정지 (길게 누르면 일시 2배속)', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['R'], label: '재생 속도 순환 (1x → 1.5x → 2x → 2.5x → 3x)', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['↑', '↓'], label: '음량 조절 (5% 단위 / Ctrl 1% 단위)', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['M'], label: '음소거 토글', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['Ctrl / Shift', '← / →'], label: '재생 탐색 (기본 Ctrl 1초 / Shift 10초 / Ctrl+Shift 30초)', note: 'F1 설정에서 초 단위 변경 가능', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['S / , / .'], label: '자막 켜기·끄기(S) 및 자막 싱크 ±0.1초(, / .)', note: '동영상 자막 로드 시', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['L'], label: '가사 패널 표시 / 숨김', note: '음원 .lrc 또는 내장 가사 로드 시', category: 'playback', categoryLabel: '동영상 / 음악' },
  { keys: ['P'], label: 'PIP(Picture-in-Picture) 모드 전환', note: '동영상 전용', category: 'playback', categoryLabel: '동영상 / 음악' },
];
