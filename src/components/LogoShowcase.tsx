import { useState } from 'react';
import { LOGO_CONCEPTS } from '../data/logoConcepts';

export function LogoShowcase() {
  const [surfaceTone, setSurfaceTone] = useState<'dark' | 'light'>('dark');

  return (
    <section id="logos" aria-labelledby="logos-heading" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-zinc-800 pb-6">
        <div>
          <h2 id="logos-heading" className="text-2xl font-semibold tracking-tight text-white">
            새 앱 로고 시안 4종
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            현재 빌드에는 <strong className="text-zinc-200 font-medium">01. 프리즘 플레이</strong>가 적용되어 있습니다.
            원하시는 시안을 말씀해 주시면 바로 교체해 빌드해 드립니다.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="아이콘 배경 미리보기 전환"
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={surfaceTone === 'dark'}
            onClick={() => setSurfaceTone('dark')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              surfaceTone === 'dark' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            다크 바탕
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={surfaceTone === 'light'}
            onClick={() => setSurfaceTone('light')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              surfaceTone === 'light' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            밝은 바탕
          </button>
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {LOGO_CONCEPTS.map((concept) => (
          <article
            key={concept.id}
            className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-5 flex flex-col justify-between gap-5"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-blue-400 tabular-nums">{concept.number}.</span>
                {concept.isCurrentBuild ? (
                  <span className="text-blue-400 font-medium">현재 빌드 적용</span>
                ) : (
                  <span className="text-zinc-500">{concept.englishName}</span>
                )}
              </div>

              <div
                className={`rounded-lg p-5 flex items-end justify-center gap-4 transition-colors ${
                  surfaceTone === 'dark' ? 'bg-zinc-950' : 'bg-zinc-100'
                }`}
              >
                <div
                  className="w-20 h-20 shrink-0"
                  aria-label={`${concept.name} 대형 아이콘`}
                  dangerouslySetInnerHTML={{ __html: concept.svg }}
                />
                <div className="flex flex-col items-center gap-2 pb-1">
                  <div
                    className="w-9 h-9 shrink-0"
                    aria-label={`${concept.name} 중간 크기 아이콘`}
                    dangerouslySetInnerHTML={{ __html: concept.svg }}
                  />
                  <div
                    className="w-5 h-5 shrink-0"
                    aria-label={`${concept.name} 작업표시줄 크기 아이콘`}
                    dangerouslySetInnerHTML={{ __html: concept.svg }}
                  />
                </div>
              </div>

              <div>
                <h3 className="text-base font-semibold text-white">{concept.name}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{concept.rationale}</p>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
