import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { rings, motionRings, frameName } from '../public/character-viewer/views.js';

const outputRoot = path.resolve('dist');

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  }));
  return nested.flat();
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function localTargets(html) {
  const targets = [];
  const attributes = /(?:href|src|srcset)=(?:"([^"]+)"|'([^']+)')/g;
  for (const match of html.matchAll(attributes)) {
    const value = match[1] ?? match[2];
    if (match[0].startsWith('srcset')) {
      targets.push(...value.split(',').map((item) => item.trim().split(/\s+/)[0]));
    } else {
      targets.push(value);
    }
  }
  return targets.filter((target) => (
    target
    && !target.startsWith('#')
    && !target.startsWith('//')
    && !/^[a-z][a-z\d+.-]*:/i.test(target)
  ));
}

async function resolvesFrom(htmlFile, rawTarget) {
  const cleanTarget = decodeURIComponent(rawTarget.split(/[?#]/, 1)[0]);
  if (!cleanTarget) return true;

  const candidate = cleanTarget.startsWith('/')
    ? path.join(outputRoot, cleanTarget.slice(1))
    : path.resolve(path.dirname(htmlFile), cleanTarget);

  if (await exists(candidate)) return true;
  return exists(path.join(candidate, 'index.html'));
}

const files = await walk(outputRoot);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const problems = [];
const expectedCharacter = new Set(['media/character/overlook/cover-sm.webp', 'media/character/overlook/cover-lg.webp',
  'media/character/ronghuang-reference-sm.webp', 'media/character/ronghuang-reference-lg.webp']);
const publicModels = new Set(['models/ronghuang-atlas.glb', 'models/ronghuang-atlas-mobile-v1.glb']);
const views = ['frames/start.webp', 'frames/face.webp'];
for (const [ring,count] of rings.entries()) {
  for (let i=0;i<count;i++) views.push(`frames/${frameName(ring,i)}.webp`);
}
for (const profile of ['compact','large']) {
  for (const zone of ['mid','up','down']) views.push(`spin-v1/${profile}-${zone}.webp`);
  for (const ring of motionRings.keys()) views.push(`spin-v1/${profile}-${ring}.pack`);
}
const viewerFiles = new Set(['viewer.html', 'angles.js', 'views.js', 'motion-cache.js', ...views]
  .map(name => `character-viewer/${name}`));
for (const file of files) {
  const relative = path.relative(outputRoot, file).split(path.sep).join('/');
  if (relative.startsWith('media/character/') && !expectedCharacter.delete(relative)) {
    problems.push(`Unexpected public character asset: ${relative}`);
  }
  if (relative.startsWith('character-viewer/') && !viewerFiles.delete(relative)) problems.push(`Unexpected viewer asset: ${relative}`);
  if (/\.(blend\d*|glb|gltf|fbx|obj|stl|usdz|ply|splat|spz|exr)$/i.test(relative) && !publicModels.has(relative)) {
    problems.push(`Unexpected public geometry or render source: ${relative}`);
  }
}
for (const name of viewerFiles) problems.push(`Missing viewer asset: ${name}`);
for (const name of expectedCharacter) problems.push(`Missing public character asset: ${name}`);

for (const htmlFile of htmlFiles) {
  const html = await readFile(htmlFile, 'utf8');
  const page = path.relative(outputRoot, htmlFile);
  if (html.includes('/__local_character__/')) problems.push(`${page} -> private viewer endpoint in public build`);

  if (!/<html\s[^>]*lang="zh-CN"/i.test(html)) problems.push(`${page} -> missing zh-CN language`);
  if (!/<title>[^<]+<\/title>/i.test(html)) problems.push(`${page} -> missing page title`);
  if (!/<meta\s[^>]*name="description"[^>]*content="[^"]+"/i.test(html)) {
    problems.push(`${page} -> missing meta description`);
  }
  for (const imageTag of html.matchAll(/<img\b[^>]*>/gi)) {
    // Empty alt is valid for decorative images; the attribute itself is required.
    if (!/\salt(?:\s|=|>)/i.test(imageTag[0])) problems.push(`${page} -> image missing alt attribute`);
  }

  for (const target of localTargets(html)) {
    if (!(await resolvesFrom(htmlFile, target))) {
      problems.push(`${page} -> missing ${target}`);
    }
  }
}

if (problems.length > 0) {
  console.error('Build validation problems:\n' + problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Validated ${htmlFiles.length} HTML pages: metadata, image alternatives, local links and media.`);
}
