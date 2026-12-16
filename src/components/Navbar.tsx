interface NavbarProps {
  onOpenPreview?: () => void;
}

export function Navbar({ onOpenPreview }: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-4">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
        >
          Menai
        </a>

        <nav
          aria-label="페이지 탐색"
          className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-zinc-400"
        >
          <a
            href="#downloads"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            다운로드
          </a>
          <a
            href="#history"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            버전 기록
          </a>
          <a
            href="#reference"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            단축키 · 포맷
          </a>
          <a
            href="https://github.com/hyobb8/Menai/releases"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 hidden sm:inline"
          >
            GitHub 릴리즈
          </a>
          {onOpenPreview && (
            <button
              type="button"
              onClick={onOpenPreview}
              className="rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs sm:text-sm font-medium text-blue-300 hover:bg-blue-600/25 hover:text-blue-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              웹 미리보기
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
