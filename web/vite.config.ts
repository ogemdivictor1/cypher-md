import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const file = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
const apk = file('../poc/android/app/build/outputs/apk/debug/app-debug.apk');
const metadata = file('../poc/android/app/build/outputs/apk/debug/output-metadata.json');
const localDownload = '/local-build/cypher-md-test.apk';

function portalAssets(): Plugin {
  let digest: { key: string; sha: string } | undefined;
  return {
    name: 'cypher-portal-assets',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0] ?? '';
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (path === '/status' || path === '/runtime.html' || path.startsWith('/socket.io/') || path.startsWith('/public/')) { res.statusCode = 404; res.end(); return; }
        try {
          if (path === '/local-build/review.json') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ preview: process.env.VITE_LOCAL_REVIEW === 'true', app: 'cypher-portal' })); return;
          }
          if (path !== '/local-build/release.json' && path !== localDownload) return next();
          if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) { res.statusCode = 403; res.end(); return; }
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          const [s, raw] = await Promise.all([stat(apk), readFile(metadata, 'utf8')]);
          const m = JSON.parse(raw), build = m.elements?.find((v: {outputFile: string}) => v.outputFile === 'app-debug.apk');
          if (m.applicationId !== 'com.cypher.md' || m.variantName !== 'debug' || !build) throw Error('Unexpected local APK metadata');
          if (path === localDownload) {
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Length', s.size);
            res.setHeader('Content-Disposition', `attachment; filename="cypher-md-${Number(build.versionCode)}-local-debug.apk"`);
            if (req.method === 'HEAD') res.end(); else await pipeline(createReadStream(apk), res);
            return;
          }
          const key = `${s.size}:${s.mtimeMs}`;
          if (digest?.key !== key) {
            const h = createHash('sha256'); for await (const chunk of createReadStream(apk)) h.update(chunk);
            digest = { key, sha: h.digest('hex') };
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ version: build.versionName, versionCode: build.versionCode, size: s.size, sha: digest.sha, url: localDownload }));
        } catch (error) {
          if (res.headersSent) return;
          const e = error as NodeJS.ErrnoException;
          if (e.code !== 'ENOENT') server.config.logger.error(`Portal ${path}: ${e.message}`);
          res.statusCode = e.code === 'ENOENT' ? 404 : 500; res.end('Local asset unavailable');
        }
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), portalAssets()], publicDir: 'static',
  server: { host: '127.0.0.1', port: 3000, strictPort: true, fs: { allow: [file('./')] } },
  preview: { host: '127.0.0.1' }
});
