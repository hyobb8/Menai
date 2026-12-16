import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'serve-downloads-with-headers',
        configureServer(server) {
          const downloadsRoot = path.resolve(__dirname, 'public/downloads');
          server.middlewares.use('/downloads', (req, res) => {
            const rawUrl = (req.url || '/').split('?')[0];
            let decodedName = rawUrl;
            try {
              decodedName = decodeURIComponent(rawUrl);
            } catch {
              res.statusCode = 400;
              res.end('Invalid download path');
              return;
            }
            const cleanRel = decodedName.replace(/^\/+/, '');
            const filePath = path.resolve(downloadsRoot, cleanRel);
            if (
              !cleanRel ||
              !filePath.startsWith(downloadsRoot + path.sep) ||
              !fs.existsSync(filePath) ||
              !fs.statSync(filePath).isFile()
            ) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('Download artifact not found');
              return;
            }

            const stat = fs.statSync(filePath);
            const fileName = path.basename(filePath);
            const contentType = fileName.endsWith('.zip')
              ? 'application/zip'
              : fileName.endsWith('.txt')
                ? 'text/plain; charset=utf-8'
                : 'application/octet-stream';

            res.statusCode = 200;
            res.setHeader('Content-Type', contentType);
            res.setHeader('Content-Length', String(stat.size));
            res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('X-Content-Type-Options', 'nosniff');

            if (req.method === 'HEAD') {
              res.end();
              return;
            }

            fs.createReadStream(filePath).pipe(res);
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@tauri-apps/api/core': path.resolve(__dirname, 'src/preview/tauriShim/apiCore.ts'),
        '@tauri-apps/api/path': path.resolve(__dirname, 'src/preview/tauriShim/apiPath.ts'),
        '@tauri-apps/api/webview': path.resolve(__dirname, 'src/preview/tauriShim/apiWebview.ts'),
        '@tauri-apps/api/window': path.resolve(__dirname, 'src/preview/tauriShim/apiWindow.ts'),
        '@tauri-apps/plugin-dialog': path.resolve(__dirname, 'src/preview/tauriShim/pluginDialog.ts'),
        '@tauri-apps/plugin-fs': path.resolve(__dirname, 'src/preview/tauriShim/pluginFs.ts'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
