import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { assets, root } from './files.mjs';
import { petApi } from './api.mjs';

const state = path.resolve(process.env.JANDOS_DATA || path.join(root, '.local'));
const uploads = path.join(state, 'photos');
await mkdir(uploads, { recursive: true });
const db = new DatabaseSync(path.join(state, 'notices.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS local_migrations (tag TEXT PRIMARY KEY)');
const migrations = JSON.parse(await readFile(path.join(root, 'drizzle/meta/_journal.json'), 'utf8'));
for (const { tag } of migrations.entries) {
  if (db.prepare('SELECT 1 FROM local_migrations WHERE tag = ?').get(tag)) continue;
  const sql = await readFile(path.join(root, 'drizzle', tag + '.sql'), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO local_migrations (tag) VALUES (?)').run(tag);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
const env = {
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  DB: {
    prepare(sql) {
      const statement = db.prepare(sql);
      const wrapped = (...args) => ({
        bind: wrapped, all: () => ({ results: statement.all(...args) }),
        first: () => statement.get(...args), run: () => statement.run(...args),
      });
      return wrapped();
    },
  },
  BUCKET: {
    put: (id, image) => writeFile(path.join(uploads, id), image),
    async get(id) {
      try { return { body: await readFile(path.join(uploads, id)) }; }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    delete: id => rm(path.join(uploads, id), { force: true }),
  },
};
const files = new Map(await assets());
const port = Number(process.env.JANDOS_PORT || 8080);
const host = process.env.JANDOS_HOST || '127.0.0.1';
const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, 'http://' + (incoming.headers.host || host + ':' + port));
    if (url.pathname.startsWith('/api/')) {
      const hasBody = incoming.method === 'POST';
      const request = new Request(url, { method: incoming.method, headers: incoming.headers,
        ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}) });
      const response = await petApi(request, env, url.pathname);
      const headers = Object.fromEntries(response.headers);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) headers['set-cookie'] = cookies;
      outgoing.writeHead(response.status, headers);
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
      return;
    }
    const file = files.get(url.pathname === '/' ? '/index.html' : url.pathname);
    if (!file) { outgoing.writeHead(404).end('Not found'); return; }
    if (!['GET', 'HEAD'].includes(incoming.method)) { outgoing.writeHead(405).end(); return; }
    const headers = { 'content-type': file.type, 'cache-control': 'no-cache' };
    if (file.type.startsWith('text/html')) headers['cross-origin-opener-policy'] = 'same-origin-allow-popups';
    outgoing.writeHead(200, headers);
    outgoing.end(incoming.method === 'HEAD' ? undefined : file.content);
  } catch (error) {
    console.error(error.message);
    if (!outgoing.headersSent) outgoing.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    outgoing.end(JSON.stringify({ error: 'storage_error' }));
  }
});
server.listen(port, host, () => console.log('JanDos: http://' + host + ':' + server.address().port + '/#/izdeu'));
