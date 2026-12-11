import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { names, presets } from '../public/character-viewer/views.js';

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
const folder=path.join(outputRoot,'character-viewer/stops-v1');
const groups=JSON.parse(await readFile(path.join(folder,'index.json'),'utf8'));
const ids=groups.flatMap(g=>g.names);
if(ids.length!==228 || names.some(n=>!ids.includes(n)) || groups[0].names.length!==9 ||
   Object.values(presets).some(p=>!groups[0].names.includes(p.name))) throw Error('Invalid stop layout');
const viewerFiles=new Set(['viewer.html','angles.js','views.js','view-store.js','interpolate.js','stops-v1/index.json']
  .map(n=>'character-viewer/'+n));
let imageBytes=0;
for(const g of groups){
  if(!/^views-[a-f0-9]{16}\.pack$/.test(g.file)) throw Error('Invalid image pack name');
  const data=await readFile(path.join(folder,g.file));
  const hash=createHash('sha256').update(data).digest('hex').slice(0,16);
  if(g.file!=='views-'+hash+'.pack' || g.bytes!==data.length || data.readUInt32LE(0)!==g.names.length) throw Error(g.file);
  let at=4*(g.names.length+1);
  for(let i=0;i<g.names.length;i++){
    const size=data.readUInt32LE(4+4*i);
    if(data.toString('ascii',at,at+4)!=='RIFF' || data.toString('ascii',at+8,at+12)!=='WEBP' ||
       data.readUInt32LE(at+4)+8!==size) throw Error('Unexpected frame in '+g.file);
    at+=size;
  }
  if(at!==data.length) throw Error('Unexpected trailing data');
  imageBytes+=data.length;
  viewerFiles.add('character-viewer/stops-v1/'+g.file);
}
if(imageBytes>19*1048576) throw Error('Character images exceed 19 MiB');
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
