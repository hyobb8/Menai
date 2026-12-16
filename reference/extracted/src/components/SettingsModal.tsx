import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Monitor, X } from 'lucide-react';

export interface ViewerSettings {
  viewerBgColor: string;
  imageRendering: string;
  audioAlbumArtBg: boolean;
  confirmBeforeDelete: boolean;
}

interface SettingsModalProps {
  settings: ViewerSettings;
  onUpdateSettings: (newSettings: Partial<ViewerSettings>) => void;
  onClose: () => void;
}

const SettingRow = ({ title, description, children }: { title: string; description: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between p-4 bg-white/5 rounded-xl border border-white/5">
    <div className="flex flex-col gap-1">
      <span className="text-white font-medium">{title}</span>
      <span className="text-zinc-500 text-xs">{description}</span>
    </div>
    {children}
  </div>
);

const ShortcutSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3">
    <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">{title}</h3>
    <div className="space-y-2">{children}</div>
  </section>
);

const ShortcutRow = ({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4 p-3 bg-white/5 rounded-xl border border-white/5">
    <div className="min-w-0">
      <div className="text-white/80">{label}</div>
      {note && <div className="mt-1 text-[11px] text-zinc-500">{note}</div>}
    </div>
    <div className="flex gap-1 flex-wrap justify-end shrink-0">{children}</div>
  </div>
);

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-2 py-1 bg-white/10 border border-white/20 rounded-md text-sm font-mono text-white shadow-sm">
    {children}
  </kbd>
);

const Toggle = ({ checked, onClick }: { checked: boolean; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-zinc-900 ${
      checked ? 'bg-blue-600' : 'bg-zinc-600'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const SettingsModal = ({ settings, onUpdateSettings, onClose }: SettingsModalProps) => {
  const [activeTab, setActiveTab] = useState<'viewer' | 'shortcuts'>('viewer');
  const colorInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = colorInputRef.current;
    if (!input) return;

    const handleChange = (event: Event) => {
      const target = event.target as HTMLInputElement;
      onUpdateSettings({ viewerBgColor: target.value });
    };

    input.addEventListener('change', handleChange);
    return () => input.removeEventListener('change', handleChange);
  }, [activeTab, onUpdateSettings]);

  return (
    <div
      className="controls-overlay absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm pointer-events-auto"
      onClick={onClose}
      onWheel={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        className="bg-zinc-900/95 border border-white/10 rounded-2xl shadow-2xl w-full max-w-2xl h-[560px] flex overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="w-48 bg-black/20 border-r border-white/5 flex flex-col p-4 gap-2">
          <h3 className="text-zinc-500 text-xs font-bold uppercase tracking-widest mb-4 px-2">Settings</h3>

          <button
            type="button"
            onClick={() => setActiveTab('viewer')}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
              activeTab === 'viewer' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'text-zinc-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Monitor className="w-5 h-5" />
            <span className="font-medium">뷰어</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('shortcuts')}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
              activeTab === 'shortcuts' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'text-zinc-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Keyboard className="w-5 h-5" />
            <span className="font-medium">단축키</span>
          </button>
        </div>

        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-6 border-b border-white/5 flex justify-between items-center">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              {activeTab === 'viewer' ? <Monitor className="w-6 h-6 text-blue-400" /> : <Keyboard className="w-6 h-6 text-blue-400" />}
              {activeTab === 'viewer' ? '뷰어 설정' : '단축키 안내'}
            </h2>
            <button type="button" onClick={onClose} className="text-zinc-500 hover:text-white transition-colors">
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
            {activeTab === 'viewer' ? (
              <div className="space-y-6">
                <SettingRow title="배경색" description="뷰어의 배경 색상을 지정합니다.">
                  <input
                    ref={colorInputRef}
                    type="color"
                    defaultValue={settings.viewerBgColor}
                    className="w-10 h-10 rounded-lg border-2 border-white/20 bg-transparent cursor-pointer overflow-hidden"
                  />
                </SettingRow>

                <SettingRow title="이미지 렌더링" description="이미지와 영상의 보정 방식을 선택합니다.">
                  <div className="flex bg-zinc-800/50 p-1 rounded-lg border border-white/10 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ imageRendering: 'auto' })}
                      className={`px-4 py-1.5 text-sm font-medium rounded-md transition-all whitespace-nowrap ${
                        settings.imageRendering === 'auto' ? 'bg-blue-600 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      부드럽게
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ imageRendering: 'pixelated' })}
                      className={`px-4 py-1.5 text-sm font-medium rounded-md transition-all whitespace-nowrap ${
                        settings.imageRendering === 'pixelated' ? 'bg-blue-600 text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      선명하게
                    </button>
                  </div>
                </SettingRow>

                <SettingRow title="음원 앨범아트 배경" description="음원 재생 시 앨범아트를 배경으로 사용합니다.">
                  <Toggle checked={settings.audioAlbumArtBg} onClick={() => onUpdateSettings({ audioAlbumArtBg: !settings.audioAlbumArtBg })} />
                </SettingRow>

                <SettingRow title="삭제 확인" description="파일을 휴지통으로 보내기 전에 한 번 더 확인합니다.">
                  <Toggle checked={settings.confirmBeforeDelete} onClick={() => onUpdateSettings({ confirmBeforeDelete: !settings.confirmBeforeDelete })} />
                </SettingRow>
              </div>
            ) : (
              <div className="space-y-6">
                <ShortcutSection title="공통">
                  <ShortcutRow label="설정 열기">
                    <Kbd>F1</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="메타데이터 보기">
                    <Kbd>Tab</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="몰입형 전체화면">
                    <Kbd>F</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="창 최대화 / 복원">
                    <Kbd>Alt</Kbd>
                    <Kbd>Enter</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="이전 / 다음 미디어">
                    <Kbd>&larr;</Kbd>
                    <Kbd>&rarr;</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="클립보드 복사">
                    <Kbd>Ctrl</Kbd>
                    <Kbd>C</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="파일 삭제">
                    <Kbd>Delete</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="종료 / 뒤로가기">
                    <Kbd>Esc</Kbd>
                  </ShortcutRow>
                </ShortcutSection>

                <ShortcutSection title="이미지 / 동영상">
                  <ShortcutRow label="줌 맞춤 / 원본 토글">
                    <Kbd>Enter</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="마우스 휠 확대 / 축소">
                    <Kbd>Wheel</Kbd>
                  </ShortcutRow>
                </ShortcutSection>

                <ShortcutSection title="동영상 / 음악">
                  <ShortcutRow label="재생 / 일시정지">
                    <Kbd>Space</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="일시 2배속 재생">
                    <Kbd>Space</Kbd>
                    <Kbd>Hold</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="재생 속도 순환">
                    <Kbd>R</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="음소거">
                    <Kbd>M</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="짧게 / 길게 탐색" note="재생바 선택시">
                    <Kbd>&larr;</Kbd>
                    <Kbd>&rarr;</Kbd>
                    <Kbd>Shift</Kbd>
                    <Kbd>Ctrl</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="PIP 모드">
                    <Kbd>P</Kbd>
                  </ShortcutRow>
                </ShortcutSection>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
