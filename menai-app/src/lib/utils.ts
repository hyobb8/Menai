export const formatFileSize = (bytes: number) => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

export const parsePngTextChunks = async (buffer: ArrayBuffer): Promise<Record<string, string>> => {
  const view = new DataView(buffer);
  const textChunks: Record<string, string> = {};

  if (view.byteLength < 8 || view.getUint32(0) !== 0x89504E47 || view.getUint32(4) !== 0x0D0A1A0A) {
    return {};
  }

  let offset = 8;
  while (offset < view.byteLength) {
    if (offset + 8 > view.byteLength) break;
    const length = view.getUint32(offset);
    const type = String.fromCharCode(
      view.getUint8(offset + 4),
      view.getUint8(offset + 5),
      view.getUint8(offset + 6),
      view.getUint8(offset + 7)
    );

    if (type === 'tEXt') {
      const data = new Uint8Array(buffer, offset + 8, length);
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1) {
        const keyword = new TextDecoder().decode(data.slice(0, nullIdx));
        const text = new TextDecoder().decode(data.slice(nullIdx + 1));
        textChunks[keyword] = text;
      }
    } else if (type === 'iTXt') {
      const data = new Uint8Array(buffer, offset + 8, length);
      const nullIdx = data.indexOf(0);
      if (nullIdx !== -1) {
        const keyword = new TextDecoder().decode(data.slice(0, nullIdx));
        let nullCount = 0;
        let textStart = nullIdx + 1;
        for (let i = textStart; i < data.length; i++) {
          if (data[i] === 0) {
            nullCount++;
            if (nullCount === 3) {
              textStart = i + 1;
              break;
            }
          }
        }
        const text = new TextDecoder().decode(data.slice(textStart));
        textChunks[keyword] = text;
      }
    } else if (type === 'IEND') {
      break;
    }

    offset += 8 + length + 4;
  }
  return textChunks;
};
