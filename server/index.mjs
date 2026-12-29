#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApiRequest, sendJson } from './api-handler.mjs';
import { createStore } from './db-factory.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

export function createApiServer({ dbPath, catalogPath, serveStatic = true, store: injectedStore } = {}) {
  const store = injectedStore || createStore({ dbPath, catalogPath });
  const initPromise = store
    .ensureSchema()
    .then(() => store.syncCatalogFromFile(catalogPath))
    .catch((err) => {
      console.error('Database initialization failed:', err);
      return 0;
    });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      const catalogSynced = await initPromise;
      await handleApiRequest(req, res, store, { catalogSynced });
      return;
    }

    // Optional Static Production Serving (dist/)
    if (serveStatic && fs.existsSync(DIST_DIR)) {
      const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      let target = path.join(DIST_DIR, safeRel === '/' ? 'index.html' : safeRel);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        target = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(target).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheControl =
        ext === '.html'
          ? 'no-cache, no-store, must-revalidate'
          : pathname.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache';
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': cacheControl,
      });
      fs.createReadStream(target).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found.' });
  });

  return { server, store, ready: initPromise };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '127.0.0.1';
  const { server, store, ready } = createApiServer();
  ready.then((catalogSynced) => {
    server.listen(port, host, () => {
      console.log(
        `Kora API listening at http://${host}:${port} (driver: ${store.driver}, catalog synced: ${catalogSynced} listings)`,
      );
    });
  });
}
