import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assets, root } from './files.mjs';

const dist = path.join(root, 'dist');
const folders = ['server', '.openai', 'drizzle/meta'];
for (const name of folders) await mkdir(path.join(dist, name), { recursive: true });
const journalName = 'drizzle/meta/_journal.json';
const journal = JSON.parse(await readFile(path.join(root, journalName), 'utf8'));
for (const name of ['.openai/hosting.json', journalName, ...journal.entries.map(({ tag }) => 'drizzle/' + tag + '.sql')]) {
  await copyFile(path.join(root, name), path.join(dist, name));
}
const packed = Object.fromEntries((await assets()).map(([name, file]) => [
  name, [file.type, file.content.toString('base64')],
]));
const api = (await readFile(path.join(root, 'server/api.mjs'), 'utf8')).replace('export async function petApi', 'async function petApi');
const output = 'const assets = ' + JSON.stringify(packed) + ';\n' + api + `
export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith('/api/')) {
      try { return await petApi(request, env, pathname); }
      catch (error) {
        console.error('JanDos storage request failed', error);
        return json({ error: 'storage_error' }, 503);
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    const file = Object.hasOwn(assets, pathname === '/' ? '/index.html' : pathname)
      ? assets[pathname === '/' ? '/index.html' : pathname] : null;
    if (!file) return new Response('Not found', { status: 404 });
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(file[1]), char => char.charCodeAt(0));
    return new Response(bytes, { headers: {
      'Content-Type': file[0],
      'Cache-Control': (pathname.startsWith('/vendor/') || pathname.startsWith('/data/dogs/')) ? 'public, max-age=86400' : 'no-cache',
      ...(file[0].startsWith('text/html') ? { 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Referrer-Policy': 'strict-origin-when-cross-origin' } : {}),
    } });
  },
};
`;
await writeFile(path.join(dist, 'server/index.js'), output);
console.log('Workers artifact generated with ' + Object.keys(packed).length + ' assets.');
