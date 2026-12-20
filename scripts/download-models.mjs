import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../public/models/', import.meta.url);
const { assets } = JSON.parse(await readFile(new URL('sources.json', root), 'utf8'));
for (const asset of assets) {
  const response = await fetch(asset.api);
  if (!response.ok) throw new Error(`${asset.id}: ${response.status}`);
  const files = (await response.json()).gltf['1k'].gltf;
  const entries = [[`${asset.id}_1k.gltf`, files], ...Object.entries(files.include)];
  const assetRoot = path.resolve(fileURLToPath(root), asset.id);
  for (const [name, file] of entries) {
    const target = path.resolve(assetRoot, name);
    const relative = path.relative(assetRoot, target);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || /[%:?#]/.test(name)) throw new Error('Invalid asset path');
    const url = new URL(file.url);
    if (url.protocol !== 'https:' || url.hostname !== 'dl.polyhaven.org') throw new Error('Unexpected asset host');
    let existing;
    try { existing = await readFile(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (existing && existing.length === file.size && createHash('md5').update(existing).digest('hex') === file.md5) continue;
    const download = await fetch(url);
    if (!download.ok) throw new Error(`${name}: ${download.status}`);
    const data = Buffer.from(await download.arrayBuffer());
    if (data.length !== file.size || createHash('md5').update(data).digest('hex') !== file.md5) throw new Error(`Checksum mismatch: ${name}`);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }
  console.log(`${asset.id}: ${entries.length} verified files`);
}
