import { useState } from 'react';
import { MEDIA_FORMATS, SHORTCUTS } from '../data/menaiCatalog';
import {
  filterFormats,
  filterShortcuts,
  type FormatFilter,
  type ShortcutFilter,
} from '../utils/releaseUtils';

type ReferenceTab = 'shortcuts' | 'formats';

const FORMAT_TABS: { id: FormatFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'image', label: '이미지' },
  { id: 'video', label: '동영상' },
  { id: 'audio', label: '오디오' },
];

const SHORTCUT_TABS: { id: ShortcutFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'common', label: '공통' },
  { id: 'visual', label: '이미지 / 동영상' },
  { id: 'playback', label: '동영상 / 음악' },
];

export function FormatsAndShortcuts() {
  const [activeTab, setActiveTab] = useState<ReferenceTab>('shortcuts');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [shortcutFilter, setShortcutFilter] = useState<ShortcutFilter>('all');

  const visibleFormats = filterFormats(MEDIA_FORMATS, formatFilter);
  const visibleShortcuts = filterShortcuts(SHORTCUTS, shortcutFilter);

  return (
    <section id="reference" aria-labelledby="reference-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          <h2 id="reference-heading" className="text-xl font-semibold tracking-tight text-white">
            단축키 · 지원 포맷
          </h2>

          <div
            role="tablist"
            aria-label="참고 정보 전환"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'shortcuts'}
              onClick={() => setActiveTab('shortcuts')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'shortcuts'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              주요 단축키
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'formats'}
              onClick={() => setActiveTab('formats')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'formats'
                  ? 'bg-zinc-800 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              지원 포맷
            </button>
          </div>
        </div>

        {activeTab === 'shortcuts' ? (
          <div
            role="tablist"
            aria-label="단축키 분류"
            className="inline-flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 self-start sm:self-auto"
          >
            {SHORTCUT_TABS.map((tab) => {
              const active = shortcutFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setShortcutFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div
            role="tablist"
            aria-label="지원 포맷 분류"
            className="inline-flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 self-start sm:self-auto"
          >
            {FORMAT_TABS.map((tab) => {
              const active = formatFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFormatFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {activeTab === 'shortcuts' ? (
        <div className="grid gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800/80 md:grid-cols-2">
          {visibleShortcuts.map((shortcut) => (
            <div
              key={`${shortcut.category}-${shortcut.label}`}
              className="flex items-center justify-between gap-4 bg-zinc-900/90 px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <div className="text-zinc-100">{shortcut.label}</div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  {shortcut.categoryLabel}
                  {shortcut.note ? ` · ${shortcut.note}` : ''}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {shortcut.keys.map((key) => (
                  <kbd
                    key={key}
                    className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs font-mono text-zinc-200 whitespace-nowrap"
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800/80 md:grid-cols-2">
          {visibleFormats.map((item) => (
            <div
              key={item.ext}
              className="flex items-start justify-between gap-4 bg-zinc-900/90 px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <div className="font-mono font-medium text-white">{item.ext}</div>
                <p className="mt-0.5 text-xs text-zinc-400">{item.notes}</p>
              </div>
              <span className="text-xs text-zinc-400 whitespace-nowrap shrink-0">
                {item.categoryLabel}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
