import { CAPABILITIES } from '../data/menaiCatalog';

export function CapabilitiesSection() {
  return (
    <section id="capabilities" aria-labelledby="capabilities-heading" className="space-y-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between border-b border-zinc-800 pb-6">
        <div>
          <h2 id="capabilities-heading" className="text-2xl font-semibold tracking-tight text-white">
            빌드에 포함된 핵심 기능
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            탐색기 실시간 정렬 동기화, WebDAV·Taildrive 파일 핸들 해제 삭제, 폴더에서 보기, 자막·가사·GIF 제어 및 원본 보존 저장이 반영되었습니다.
          </p>
        </div>
        <p className="text-xs font-mono text-zinc-400 tabular-nums shrink-0 md:whitespace-nowrap">
          Tauri v2.10.3 · WebView2 정적 링크 · Rust 네이티브 명령 17종
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-12">
        {CAPABILITIES.map((item, idx) => {
          const spanClass = idx === 0 || idx === 3 ? 'md:col-span-7' : 'md:col-span-5';
          return (
            <article
              key={item.number}
              className={`${spanClass} rounded-xl border border-zinc-800 bg-zinc-900/40 p-6 flex flex-col justify-between gap-4`}
            >
              <div>
                <div className="text-xs font-mono text-blue-400 tabular-nums">
                  {item.number}.
                </div>
                <h3 className="mt-2 text-lg font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-300">{item.summary}</p>
              </div>
              <p className="pt-4 border-t border-zinc-800/80 text-xs leading-relaxed text-zinc-400">
                {item.detail}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
