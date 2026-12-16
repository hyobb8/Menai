export const WEB_PREVIEW_CLOSE_EVENT = 'menai-web-close';

const shimWindow = {
  async setTitle(title: string): Promise<void> {
    if (typeof document !== 'undefined') {
      document.title = title ? `${title} · 웹 미리보기` : 'Menai · 웹 미리보기';
    }
  },
  async toggleMaximize(): Promise<void> {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      await document.exitFullscreen().catch(() => {});
    }
  },
  async close(): Promise<void> {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(WEB_PREVIEW_CLOSE_EVENT));
    }
  },
};

export function getCurrentWindow() {
  return shimWindow;
}
