import { execFileSync } from 'node:child_process';
import { readdir, mkdir, copyFile, cp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

execFileSync(process.execPath, ['node_modules/tailwindcss/lib/cli.js', '-i', 'assets/utilities.input.css', '-o', 'assets/utilities.css', '--minify'], { stdio: 'inherit' });
const output = path.resolve('dist');
if (path.dirname(output) !== process.cwd() || path.basename(output) !== 'dist') throw new Error('Build output escaped the project');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
// O nginx mantém os recursos em cache por uma hora. Atualize só as URLs que mudarem.
const versions = new Map();
for (const name of await readdir('assets')) {
  if (!/\.(css|js)$/.test(name)) continue;
  const asset = 'assets/' + name;
  versions.set(asset, createHash('sha256').update(await readFile(asset)).digest('hex').slice(0, 12));
}
for (const file of await readdir('.')) {
  if (file.endsWith('.html')) {
    const html = (await readFile(file, 'utf8')).replace(/(href|src)="(assets\/[\w.-]+\.(?:css|js))"/g,
      (match, attr, asset) => versions.has(asset) ? attr + '="' + asset + '?v=' + versions.get(asset) + '"' : match);
    await writeFile(path.join('dist', file), html);
    continue;
  }
  if (/\.(svg|png|txt|xml)$/.test(file)) await copyFile(file, path.join('dist', file));
}
await cp('assets', 'dist/assets', { recursive: true, filter: p => !p.endsWith('.input.css') });
// Materiais para baixar (guias das campanhas): shiftsys.com.br/guias/<arquivo>.pdf
await cp('guias', 'dist/guias', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
const manifest = JSON.parse((await readFile('.openai/hosting.json', 'utf8')).replace(/^\uFEFF/, ''));
await writeFile('dist/.openai/hosting.json', JSON.stringify(manifest, null, 2));
console.log('Shift: static production build ready in dist/');
