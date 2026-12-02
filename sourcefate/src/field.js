import { fieldRoot, readJSON } from './ticker.js';

export const packFiles = ['a.parquet', 'b.parquet', 'b_all.parquet', 'links.parquet'];
const localLimit = 6_000_000;

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function cached(file, hash, read) {
  let root;
  // AIDEV-NOTE Cache by checksum. An interrupted write fails validation and is fetched again.
  try { root = await navigator.storage?.getDirectory?.(); } catch {}
  if (root) {
    try {
      const bytes = await (await (await root.getFileHandle(hash)).getFile()).arrayBuffer();
      if (await digest(bytes) === hash) return bytes;
    } catch {}
  }
  const bytes = await read(file);
  if (await digest(bytes) !== hash) throw new Error(`Checksum mismatch for ${file}.`);
  if (root) {
    try {
      const writer = await (await root.getFileHandle(hash, { create: true })).createWritable();
      await writer.write(bytes);
      await writer.close();
    } catch {}
  }
  return bytes;
}

export async function loadField(source) {
  const fromDrop = source.files && new Map([...source.files].map(file => [file.name, file]));
  const root = fromDrop ? null : fieldRoot(source.pair, source.id);
  const file = async name => {
    if (fromDrop) {
      const entry = fromDrop.get(name);
      if (!entry) throw new Error(`Add ${name} to the selected pack files.`);
      if (entry.size > localLimit) throw new Error(`${name} exceeds the pack budget.`);
      return entry.arrayBuffer();
    }
    const response = await fetch(new URL(name, root));
    if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
    return response.arrayBuffer();
  };
  const meta = fromDrop ? JSON.parse(new TextDecoder().decode(await file('meta.json'))) : await readJSON(new URL('meta.json', root));
  if (meta.format !== 1 || !meta.field?.name || !meta.sha256 || !Array.isArray(meta.queries)) throw new Error('Invalid Sourcefate pack metadata.');
  if (source.pair && meta.pair !== source.pair) throw new Error('Pack release pair mismatch.');
  if (meta.pair === 'dr3-dr4' && (meta.linkScope !== 'selected' || meta.verifiedBindings?.link_scope !== 'selected'
    || !meta.verifiedBindings?.probable_match_reference || !meta.verifiedBindings?.all_source_scope_reference)) {
    throw new Error('DR4 pack requires the reviewed selected-catalog link scope.');
  }
  const names = [...packFiles, 'summary.json'];
  const files = await Promise.all(names.map(name => {
    const hash = meta.sha256[name];
    if (!/^[a-f0-9]{64}$/.test(hash ?? '')) throw new Error(`Missing checksum for ${name}.`);
    return cached(name, hash, file);
  }));
  if (files.reduce((sum, bytes) => sum + bytes.byteLength, 0) > localLimit) throw new Error('Pack exceeds 6 MB.');
  const [a, b, bAll, links, summaryBytes] = files;
  return { a, b, bAll, links, meta, summary: JSON.parse(new TextDecoder().decode(summaryBytes)) };
}
