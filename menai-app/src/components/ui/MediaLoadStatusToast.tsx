import React from 'react';
import { AlertCircle, Loader2, RotateCw } from 'lucide-react';
import type { MediaLoadStatus } from '../../lib/mediaLoadRetry';

interface MediaLoadStatusToastProps {
  visible: boolean;
  status: MediaLoadStatus;
  statusText: string | null;
  onRetry?: () => void;
  className?: string;
}

export const MediaLoadStatusToast = ({
  visible,
  status,
  statusText,
  onRetry,
  className = '',
}: MediaLoadStatusToastProps) => {
  if (!visible || !statusText || status === 'ready') {
    return null;
  }

  const isFailed = status === 'failed';

  return (
    <div
      role="status"
      aria-live="polite"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`controls-overlay absolute top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 max-w-[min(90vw,420px)] rounded-xl border border-white/10 bg-black/75 px-3.5 py-2 text-xs text-zinc-100 shadow-2xl backdrop-blur-md ${
        isFailed ? 'pointer-events-auto' : 'pointer-events-none'
      } ${className}`}
    >
      {isFailed ? (
        <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
      ) : (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300 shrink-0" />
      )}
      <span className="font-medium tracking-normal whitespace-nowrap truncate">
        {statusText}
      </span>
      {isFailed && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          title="다시 시도"
          aria-label="다시 시도"
          className="ml-0.5 inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 hover:text-white transition-colors shrink-0 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
