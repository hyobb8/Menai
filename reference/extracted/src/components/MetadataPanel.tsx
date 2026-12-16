import { X, FileText } from 'lucide-react';
import { formatFileSize } from '../lib/utils';

interface MetadataPanelProps {
  fileName: string;
  filePath: string;
  fileSize: number;
  fileType: string;
  lastModified?: number;
  resolution: { w: number, h: number } | null;
  imageMetadata: Record<string, any> | null;
  audioMetadata: any | null;
  metadataStatus?: 'idle' | 'skipped' | 'loading' | 'loaded' | 'failed';
  metadataError?: string | null;
  onLoadMetadata?: () => void;
  onClose: () => void;
}

const MetaItem = ({ label, value }: { label: string, value: React.ReactNode }) => (
  <div>
    <span className="text-zinc-400 text-xs block mb-1">{label}</span>
    <p className="font-medium break-all">{value}</p>
  </div>
);

const MetaSection = ({ title, children }: { title: string, children: React.ReactNode }) => (
  <div className="border-t border-white/10 pt-3 mt-3">
    <h4 className="font-semibold text-blue-300 mb-2">{title}</h4>
    {children}
  </div>
);

export const MetadataPanel = ({ fileName, filePath, fileSize, fileType, lastModified, resolution, imageMetadata, audioMetadata, metadataStatus = 'idle', metadataError, onLoadMetadata, onClose }: MetadataPanelProps) => {
  const hasDetailedMetadata = !!audioMetadata || !!(imageMetadata && Object.keys(imageMetadata).length > 0);

  return (
    <div 
      onWheel={(e) => e.stopPropagation()}
      className="pointer-events-auto bg-black/80 backdrop-blur-md border border-white/10 rounded-xl p-4 w-80 text-white shadow-2xl overflow-y-auto max-h-[calc(100vh-120px)] custom-scrollbar animate-in fade-in zoom-in-95 duration-200 origin-top-left"
    >
      <div className="flex items-center gap-3 mb-3 border-b border-white/10 pb-2">
        <button 
          onClick={onClose}
          className="p-1 -ml-1 rounded-full hover:bg-white/20 transition-colors"
          title="닫기 (Tab)"
        >
          <X className="w-5 h-5" />
        </button>
        <h3 className="text-lg font-bold flex items-center gap-2">
          <FileText className="w-5 h-5 text-blue-400" />
          파일 정보
        </h3>
      </div>
      
      <div className="space-y-3 text-sm">
        <MetaItem label="파일명" value={fileName} />
        <MetaItem label="경로" value={<span className="text-[10px] text-zinc-400">{filePath}</span>} />
        
        <div className="grid grid-cols-2 gap-3">
          <MetaItem label="크기" value={<span className="font-mono">{formatFileSize(fileSize)}</span>} />
          <MetaItem label="유형" value={<span className="font-mono">{fileType || '알 수 없음'}</span>} />
        </div>
        
        {lastModified ? <MetaItem label="수정일" value={<span className="font-mono">{new Date(lastModified).toLocaleString()}</span>} /> : null}
        
        {resolution && (
          <MetaItem label="해상도" value={<span className="font-mono">{resolution.w} × {resolution.h}</span>} />
        )}

        {!hasDetailedMetadata && metadataStatus === 'loading' && (
          <div className="border-t border-white/10 pt-3 mt-3 text-sm text-zinc-300">
            Loading metadata...
          </div>
        )}

        {!hasDetailedMetadata && (metadataStatus === 'skipped' || metadataStatus === 'failed') && onLoadMetadata && (
          <div className="border-t border-white/10 pt-3 mt-3">
            <p className="text-sm text-zinc-300 mb-3">
              {metadataStatus === 'skipped'
                ? 'Detailed metadata was not loaded automatically for this large file.'
                : (metadataError || 'Metadata could not be loaded.')}
            </p>
            <button
              type="button"
              onClick={onLoadMetadata}
              className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
            >
              Load Details
            </button>
          </div>
        )}

        {imageMetadata && Object.keys(imageMetadata).length > 0 && (
          <MetaSection title="이미지 상세 정보">
            <div className="space-y-2">
              {Object.entries(imageMetadata).map(([key, value]) => {
                if (typeof value === 'object' && value !== null) return null;
                const excludedKeys = ['ImageWidth', 'ImageHeight', 'ExifImageWidth', 'ExifImageHeight'];
                if (excludedKeys.includes(key)) return null;
                
                return (
                  <div key={key}>
                    <span className="text-zinc-400 text-xs block mb-1">{key}</span>
                    <p className="font-mono text-xs break-all whitespace-pre-wrap bg-white/5 p-2 rounded">{String(value)}</p>
                  </div>
                );
              })}
            </div>
          </MetaSection>
        )}

        {audioMetadata && (
          <>
            <MetaSection title="오디오 메타데이터">
              {audioMetadata.common.title && <MetaItem label="제목" value={audioMetadata.common.title} />}
              {audioMetadata.common.artist && <MetaItem label="아티스트" value={audioMetadata.common.artist} />}
              {audioMetadata.common.album && <MetaItem label="앨범" value={audioMetadata.common.album} />}
              {audioMetadata.common.year && <MetaItem label="연도" value={<span className="font-mono">{audioMetadata.common.year}</span>} />}
              {audioMetadata.common.genre && audioMetadata.common.genre.length > 0 && (
                <MetaItem label="장르" value={audioMetadata.common.genre.join(', ')} />
              )}
            </MetaSection>
            
            <MetaSection title="포맷 정보">
              <div className="grid grid-cols-2 gap-3">
                {audioMetadata.format.container && <MetaItem label="컨테이너" value={<span className="font-mono">{audioMetadata.format.container}</span>} />}
                {audioMetadata.format.codec && <MetaItem label="코덱" value={<span className="font-mono">{audioMetadata.format.codec}</span>} />}
                {audioMetadata.format.bitrate && <MetaItem label="비트레이트" value={<span className="font-mono">{Math.round(audioMetadata.format.bitrate / 1000)} kbps</span>} />}
                {audioMetadata.format.sampleRate && <MetaItem label="샘플 레이트" value={<span className="font-mono">{audioMetadata.format.sampleRate / 1000} kHz</span>} />}
              </div>
            </MetaSection>
          </>
        )}
      </div>
    </div>
  );
};
