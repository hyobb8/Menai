import { webVfs } from '../webVfs';

export interface OpenDialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  multiple?: boolean;
  directory?: boolean;
  filters?: OpenDialogFilter[];
}

export interface SaveDialogOptions {
  defaultPath?: string;
  filters?: OpenDialogFilter[];
}

function buildAcceptAttr(filters?: OpenDialogFilter[]): string {
  if (!filters || filters.length === 0) return '';
  const exts = filters
    .flatMap((filter) => filter.extensions)
    .map((ext) => ext.trim().replace(/^\./, ''))
    .filter(Boolean)
    .map((ext) => `.${ext}`);
  return Array.from(new Set(exts)).join(',');
}

export async function open(options?: OpenDialogOptions): Promise<string | string[] | null> {
  if (typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '-9999px';
    input.style.opacity = '0';

    if (options?.directory) {
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      input.multiple = true;
    } else {
      // Even when App.tsx passes multiple: false, allow multi-select in browser
      // so users can browse selected siblings with <- / -> immediately.
      input.multiple = true;
      const accept = buildAcceptAttr(options?.filters);
      if (accept) {
        input.accept = accept;
      }
    }

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', onWindowFocus);
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    const finish = (value: string | string[] | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const onWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 350);
    };

    input.addEventListener('cancel', () => {
      finish(null);
    });

    input.addEventListener('change', () => {
      const files = input.files ? Array.from(input.files) : [];
      if (files.length === 0) {
        finish(null);
        return;
      }

      if (options?.directory) {
        const { rootDir } = webVfs.registerBrowserFiles(files, {
          preserveRelativePaths: false,
        });
        finish(rootDir);
        return;
      }

      const { mediaPaths, allPaths } = webVfs.registerBrowserFiles(files, {
        preserveRelativePaths: false,
      });
      const chosen = mediaPaths.length > 0 ? mediaPaths : allPaths;
      if (chosen.length === 0) {
        finish(null);
        return;
      }
      finish(options?.multiple ? chosen : chosen[0]);
    });

    document.body.appendChild(input);
    window.addEventListener('focus', onWindowFocus, { once: true });
    input.click();
  });
}

export async function save(options?: SaveDialogOptions): Promise<string | null> {
  const defaultName = options?.defaultPath?.trim() || 'menai_export.png';
  return `/web-preview/downloads/${defaultName.replace(/^[/\\]+/, '')}`;
}
