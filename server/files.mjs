import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = ['index.html', 'sw.js', 'manifest.webmanifest'];
const folders = ['css', 'js', 'icons', 'vendor', 'data'];
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

async function walk(relative) {
  const items = await readdir(path.join(root, relative), { withFileTypes: true });
  const entries = await Promise.all(items.map(item => {
    const name = relative + '/' + item.name;
    return item.isDirectory() ? walk(name) : [name];
  }));
  return entries.flat();
}

export async function assets() {
  const all = [...files, ...(await Promise.all(folders.map(walk))).flat()].sort();
  return Promise.all(all.filter(name => mime[path.extname(name)]).map(async name => [
    '/' + name,
    { type: mime[path.extname(name)], content: await readFile(path.join(root, name)) },
  ]));
}
