export interface LogoConcept {
  id: string;
  number: string;
  name: string;
  englishName: string;
  rationale: string;
  isCurrentBuild: boolean;
  svg: string;
}

export const LOGO_CONCEPTS: LogoConcept[] = [
  {
    id: 'prism-play',
    number: '01',
    name: '프리즘 플레이',
    englishName: 'Prism Play',
    rationale: '딥 슬레이트 스퀘어 위에 기하학적 M 리본과 재생(Play) 사면이 하나로 결합된 시안입니다. 이미지 프레임과 동영상·음원 재생의 정체성을 가장 간결하게 담았습니다.',
    isCurrentBuild: true,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="pp-bg" x1="24" y1="16" x2="232" y2="240" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#18181B"/>
      <stop offset="100%" stop-color="#09090B"/>
    </linearGradient>
    <linearGradient id="pp-blue" x1="128" y1="68" x2="206" y2="188" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#60A5FA"/>
      <stop offset="100%" stop-color="#2563EB"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="54" fill="url(#pp-bg)"/>
  <rect x="9.5" y="9.5" width="237" height="237" rx="52.5" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="3"/>
  <path d="M56 184V72L128 134V184H100V145L84 131V184H56Z" fill="#F4F4F5"/>
  <path d="M128 134L200 72V184H172V131L128 168V134Z" fill="url(#pp-blue)"/>
</svg>`,
  },
  {
    id: 'aperture-m',
    number: '02',
    name: '뷰파인더 M',
    englishName: 'Aperture Frame',
    rationale: '카메라 뷰파인더의 네 모서리 크롭 가이드 안에 균형 잡힌 M 모노그램과 중앙 포커스 포인트를 배치해 정밀 미디어 뷰어의 인상을 강조했습니다.',
    isCurrentBuild: false,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="8" y="8" width="240" height="240" rx="54" fill="#0B0F17"/>
  <rect x="9.5" y="9.5" width="237" height="237" rx="52.5" stroke="#3B82F6" stroke-opacity="0.22" stroke-width="3"/>
  <path d="M46 78V54C46 49.58 49.58 46 54 46H78" stroke="#60A5FA" stroke-width="10" stroke-linecap="round"/>
  <path d="M210 78V54C210 49.58 206.42 46 202 46H178" stroke="#60A5FA" stroke-width="10" stroke-linecap="round"/>
  <path d="M46 178V202C46 206.42 49.58 210 54 210H78" stroke="#60A5FA" stroke-width="10" stroke-linecap="round"/>
  <path d="M210 178V202C210 206.42 206.42 210 202 210H178" stroke="#60A5FA" stroke-width="10" stroke-linecap="round"/>
  <path d="M72 174V84H98L128 128L158 84H184V174H160V120L135 156H121L96 120V174H72Z" fill="#FAFAFA"/>
  <circle cx="128" cy="86" r="8" fill="#3B82F6"/>
</svg>`,
  },
  {
    id: 'sonic-wave',
    number: '03',
    name: '소닉 웨이브 M',
    englishName: 'Sonic Wave',
    rationale: 'Menai 오디오 비주얼라이저의 수직 스펙트럼 바에서 영감을 받아, 5개의 스펙트럼 막대가 자연스럽게 M 실루엣을 이루도록 구성한 시안입니다.',
    isCurrentBuild: false,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="sw-bg" x1="128" y1="8" x2="128" y2="248" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#111827"/>
      <stop offset="100%" stop-color="#09090B"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="54" fill="url(#sw-bg)"/>
  <rect x="9.5" y="9.5" width="237" height="237" rx="52.5" stroke="#FFFFFF" stroke-opacity="0.10" stroke-width="3"/>
  <rect x="52" y="64" width="24" height="128" rx="12" fill="#FAFAFA"/>
  <rect x="84" y="84" width="24" height="72" rx="12" fill="#93C5FD"/>
  <rect x="116" y="104" width="24" height="72" rx="12" fill="#3B82F6"/>
  <rect x="148" y="84" width="24" height="72" rx="12" fill="#93C5FD"/>
  <rect x="180" y="64" width="24" height="128" rx="12" fill="#FAFAFA"/>
</svg>`,
  },
  {
    id: 'glass-facet',
    number: '04',
    name: '글래스 패싯',
    englishName: 'Glass Facet',
    rationale: '블루 톤과 스노우 화이트의 두 기하학적 평면이 겹쳐 M을 형성합니다. 작은 작업표시줄 크기(16px)에서도 뭉개지지 않고 선명하게 읽히도록 설계했습니다.',
    isCurrentBuild: false,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="8" y="8" width="240" height="240" rx="54" fill="#18181B"/>
  <rect x="9.5" y="9.5" width="237" height="237" rx="52.5" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="3"/>
  <path d="M56 184V86C56 76 68 70 76 76L146 132L126 154L84 120V184H56Z" fill="#E4E4E7"/>
  <path d="M200 184V86C200 76 188 70 180 76L110 132L128 156L172 120V184H200Z" fill="#3B82F6"/>
</svg>`,
  },
];
