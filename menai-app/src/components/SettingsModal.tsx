import React, { useState } from 'react';
import { Keyboard, Monitor, SlidersHorizontal, X } from 'lucide-react';
import buildInfo from '../buildInfo.json';

export type SubtitleOutlineStyle = 'outline' | 'shadow' | 'box';

export interface ViewerSettings {
  viewerBgColor: string;
  imageRendering: string;
  audioAlbumArtBg: boolean;
  confirmBeforeDelete: boolean;
  seekStepCtrl: number;
  seekStepShift: number;
  seekStepCtrlShift: number;
  subtitleEnabled: boolean;
  subtitleFontSize: number;
  subtitleColor: string;
  subtitleOutline: SubtitleOutlineStyle;
}

interface SettingsModalProps {
  settings: ViewerSettings;
  onUpdateSettings: (newSettings: Partial<ViewerSettings>) => void;
  onClose: () => void;
}

const SettingRow = ({ title, description, children }: { title: string; description: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4 p-4 bg-white/5 rounded-xl border border-white/5">
    <div className="flex flex-col gap-1 min-w-0">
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
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-zinc-900 ${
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

const SeekSecondsInput = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) => (
  <div className="flex items-center gap-1.5 shrink-0">
    <input
      type="number"
      min={0.1}
      max={600}
      step={0.5}
      value={value}
      onChange={(event) => {
        const parsed = parseFloat(event.target.value);
        if (Number.isFinite(parsed) && parsed > 0) {
          onChange(Math.min(600, Math.max(0.1, Number(parsed.toFixed(1)))));
        }
      }}
      className="w-20 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-right text-sm font-mono text-white outline-none focus:border-blue-500"
    />
    <span className="text-xs text-zinc-400">초</span>
  </div>
);

export const SettingsModal = ({ settings, onUpdateSettings, onClose }: SettingsModalProps) => {
  const [activeTab, setActiveTab] = useState<'viewer' | 'playback' | 'shortcuts'>('viewer');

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
            onClick={() => setActiveTab('playback')}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
              activeTab === 'playback' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20' : 'text-zinc-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-5 h-5" />
            <span className="font-medium">재생 · 자막</span>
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

          <div className="mt-auto px-2 pt-3 border-t border-white/5 text-xs text-zinc-500">
            <div>빌드 버전</div>
            <div className="mt-0.5 font-mono text-zinc-300">{buildInfo.buildVersion}</div>
          </div>
        </div>

        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-6 border-b border-white/5 flex justify-between items-center">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              {activeTab === 'viewer' ? (
                <Monitor className="w-6 h-6 text-blue-400" />
              ) : activeTab === 'playback' ? (
                <SlidersHorizontal className="w-6 h-6 text-blue-400" />
              ) : (
                <Keyboard className="w-6 h-6 text-blue-400" />
              )}
              {activeTab === 'viewer' ? '뷰어 설정' : activeTab === 'playback' ? '재생 및 자막 설정' : '단축키 안내'}
            </h2>
            <button type="button" onClick={onClose} className="text-zinc-500 hover:text-white transition-colors">
              <X className="w-6 h-6" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
            {activeTab === 'viewer' ? (
              <div className="space-y-4">
                <SettingRow title="배경색" description="뷰어의 배경 색상을 지정합니다.">
                  <label
                    className="relative block w-10 h-10 rounded-lg border border-white/25 cursor-pointer overflow-hidden shrink-0 focus-within:ring-2 focus-within:ring-blue-500"
                    style={{ backgroundColor: settings.viewerBgColor }}
                    title="배경색 선택"
                  >
                    <input
                      type="color"
                      value={settings.viewerBgColor}
                      onChange={(event) => onUpdateSettings({ viewerBgColor: event.target.value })}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      aria-label="배경색 선택"
                    />
                  </label>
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
            ) : activeTab === 'playback' ? (
              <div className="space-y-6">
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">재생 탐색 단위</h3>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ seekStepCtrl: 1, seekStepShift: 10, seekStepCtrlShift: 30 })}
                      className="text-xs text-blue-400 hover:text-blue-300"
                    >
                      기본값 복원 (1 / 10 / 30초)
                    </button>
                  </div>

                  <SettingRow title="짧은 탐색 (Ctrl + ← / →)" description="정밀한 구간 이동 간격을 지정합니다.">
                    <SeekSecondsInput value={settings.seekStepCtrl} onChange={(next) => onUpdateSettings({ seekStepCtrl: next })} />
                  </SettingRow>

                  <SettingRow title="중간 탐색 (Shift + ← / →)" description="일반적인 건너뛰기 간격을 지정합니다.">
                    <SeekSecondsInput value={settings.seekStepShift} onChange={(next) => onUpdateSettings({ seekStepShift: next })} />
                  </SettingRow>

                  <SettingRow title="긴 탐색 (Ctrl + Shift + ← / →)" description="장면 크게 건너뛰기 간격을 지정합니다.">
                    <SeekSecondsInput value={settings.seekStepCtrlShift} onChange={(next) => onUpdateSettings({ seekStepCtrlShift: next })} />
                  </SettingRow>
                </section>

                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-zinc-500">자막 표시 (SRT · ASS · VTT · SMI)</h3>

                  <SettingRow title="자막 표시 사용" description="같은 이름의 자막 자동 로드 및 화면 표시를 켭니다.">
                    <Toggle checked={settings.subtitleEnabled} onClick={() => onUpdateSettings({ subtitleEnabled: !settings.subtitleEnabled })} />
                  </SettingRow>

                  <SettingRow title="글자 크기" description={`현재 ${settings.subtitleFontSize}px`}>
                    <div className="flex items-center gap-3 w-44 shrink-0">
                      <input
                        type="range"
                        min={16}
                        max={56}
                        step={2}
                        value={settings.subtitleFontSize}
                        onChange={(event) => onUpdateSettings({ subtitleFontSize: parseInt(event.target.value, 10) })}
                        className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-blue-500"
                      />
                    </div>
                  </SettingRow>

                  <SettingRow title="자막 색상" description="자막 본문의 글자 색상을 선택합니다.">
                    <label
                      className="relative block w-10 h-10 rounded-lg border border-white/25 cursor-pointer overflow-hidden shrink-0 focus-within:ring-2 focus-within:ring-blue-500"
                      style={{ backgroundColor: settings.subtitleColor }}
                      title="자막 색상 선택"
                    >
                      <input
                        type="color"
                        value={settings.subtitleColor}
                        onChange={(event) => onUpdateSettings({ subtitleColor: event.target.value })}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        aria-label="자막 색상 선택"
                      />
                    </label>
                  </SettingRow>

                  <SettingRow title="자막 외곽선 / 배경" description="가독성을 높이기 위한 외곽선 스타일을 선택합니다.">
                    <div className="flex bg-zinc-800/50 p-1 rounded-lg border border-white/10 shrink-0">
                      {(
                        [
                          { id: 'outline', label: '외곽선' },
                          { id: 'shadow', label: '그림자' },
                          { id: 'box', label: '반투명 배경' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ subtitleOutline: opt.id })}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap ${
                            settings.subtitleOutline === opt.id
                              ? 'bg-blue-600 text-white shadow-md'
                              : 'text-zinc-400 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                </section>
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
                  <ShortcutRow label="파일 이름 변경">
                    <Kbd>F2</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="클립보드 복사" note="파일 · 픽셀/프레임 동시 복사">
                    <Kbd>Ctrl</Kbd>
                    <Kbd>C</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="파일 삭제">
                    <Kbd>Delete</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="종료">
                    <Kbd>Esc</Kbd>
                  </ShortcutRow>
                </ShortcutSection>

                <ShortcutSection title="이미지 / 동영상 / GIF">
                  <ShortcutRow label="줌 맞춤 / 원본 토글">
                    <Kbd>Enter</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="마우스 휠 확대 / 축소">
                    <Kbd>Wheel</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="1프레임 뒤로 / 앞으로" note="동영상 및 움직이는 GIF">
                    <Kbd>[</Kbd>
                    <Kbd>]</Kbd>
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
                  <ShortcutRow label="음량 조절" note="5% 단위 / Ctrl 1% 단위">
                    <Kbd>&uarr;</Kbd>
                    <Kbd>&darr;</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="음소거">
                    <Kbd>M</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="짧은 탐색" note={`${settings.seekStepCtrl}초 단위`}>
                    <Kbd>Ctrl</Kbd>
                    <Kbd>&larr;</Kbd>
                    <Kbd>&rarr;</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="중간 탐색" note={`${settings.seekStepShift}초 단위`}>
                    <Kbd>Shift</Kbd>
                    <Kbd>&larr;</Kbd>
                    <Kbd>&rarr;</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="긴 탐색" note={`${settings.seekStepCtrlShift}초 단위`}>
                    <Kbd>Ctrl</Kbd>
                    <Kbd>Shift</Kbd>
                    <Kbd>&larr;</Kbd>
                    <Kbd>&rarr;</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="자막 켜기 / 끄기 · 싱크 ±0.1초" note="동영상 자막 로드 시">
                    <Kbd>S</Kbd>
                    <Kbd>,</Kbd>
                    <Kbd>.</Kbd>
                  </ShortcutRow>
                  <ShortcutRow label="가사 패널 토글" note="음원 가사 로드 시">
                    <Kbd>L</Kbd>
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
