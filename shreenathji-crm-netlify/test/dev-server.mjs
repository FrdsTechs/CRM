// Runs the CRM on this computer for testing: npm run dev, then open http://localhost:8899
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { getStore } from '@netlify/blobs';
import { BlobsServer } from '@netlify/blobs/server';
import { blobStore } from '../netlify/functions/api.mjs';
import { handle } from '../netlify/lib/core.mjs';

const root = new URL('../public/', import.meta.url).pathname, port = +process.env.PORT || 8899;
const dir = process.env.DATA_DIR || new URL('../.dev-data', import.meta.url).pathname;
await mkdir(dir, { recursive: true });
const blobs = new BlobsServer({ directory: dir, token: 'dev' });
const { port: bp } = await blobs.start(), url = `http://localhost:${bp}`;
const store = blobStore(getStore({ name: 'crm', siteID: 'dev', token: 'dev', edgeURL: url, uncachedEdgeURL: url, consistency: 'strong' }));
const master = process.env.CRM_MASTER_PASSWORD || 'local-test-only';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript' };

http.createServer(async (q, s) => {
  try {
    const path = new URL(q.url, 'http://x').pathname;
    if (path === '/api') {
      const body = []; for await (const c of q) body.push(c);
      const r = await handle(new Request('http://localhost' + q.url, { method: q.method, headers: q.headers, ...(q.method === 'POST' ? { body: Buffer.concat(body) } : {}) }), store, master);
      s.writeHead(r.status, Object.fromEntries(r.headers)); return s.end(await r.text());
    }
    const f = join(root, normalize(path === '/' ? '/index.html' : path));
    const data = await readFile(f);
    s.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); s.end(data);
  } catch (e) { if (e.code !== 'ENOENT') console.error(e); s.writeHead(404); s.end('Not found'); }
}).listen(port, () => console.log(`CRM on http://localhost:${port}  login: master / ${master}`));
