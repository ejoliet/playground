export function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"';
export function csv(columns, rows) {
  return [columns, ...rows.map(row => columns.map(name => row[name]))].map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
}

const xml = value => String(value ?? '').replace(/[<>&'"]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]);
export function votable(columns, rows, meta) {
  const decimals = /^(delta_|z_)/;
  const fields = columns.map(name => {
    const numeric = decimals.test(name);
    const unit = name === 'delta_parallax' ? 'mas' : name.startsWith('delta_pm') ? 'mas.yr**-1' : null;
    return `<FIELD name="${xml(name)}" datatype="${name === 'older_id' ? 'long' : numeric ? 'double' : 'char" arraysize="*'}"${unit ? ` unit="${unit}"` : ''}/>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<VOTABLE version="1.4" xmlns="http://www.ivoa.net/xml/VOTable/v1.3"><RESOURCE type="results">
<INFO name="QUERY_STATUS" value="OK"/><INFO name="sourcefate.provenance" value="meta.json">${xml(JSON.stringify(meta))}</INFO>
<TABLE>${fields.join('')}<DATA><TABLEDATA>${rows.map(row => '<TR>' + columns.map(name => `<TD>${xml(row[name])}</TD>`).join('') + '</TR>').join('')}</TABLEDATA></DATA></TABLE>
</RESOURCE></VOTABLE>`;
}

function crc32(bytes) {
  let checksum = -1;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let i = 0; i < 8; i++) checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
  }
  return ~checksum >>> 0;
}

export function archive(files) {
  const encoder = new TextEncoder();
  const local = [], central = [];
  let offset = 0, directoryLength = 0;
  for (const [name, value] of Object.entries(files)) {
    const filename = encoder.encode(name), bytes = encoder.encode(value);
    const crc = crc32(bytes);
    const header = new DataView(new ArrayBuffer(30)), entry = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x04034b50, true); entry.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true);
    header.setUint16(12, 33, true); entry.setUint16(14, 33, true);
    for (const [record, base] of [[header, 14], [entry, 16]]) {
      record.setUint32(base, crc, true); record.setUint32(base + 4, bytes.length, true);
      record.setUint32(base + 8, bytes.length, true); record.setUint16(base + 12, filename.length, true);
    }
    entry.setUint32(42, offset, true);
    local.push(header.buffer, filename, bytes);
    central.push(entry.buffer, filename);
    offset += header.byteLength + filename.length + bytes.length;
    directoryLength += entry.byteLength + filename.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, directoryLength, true);
  end.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.buffer], { type: 'application/zip' });
}

async function rpc(method, ...params) {
  const value = input => `<value>${typeof input === 'object'
    ? '<struct>' + Object.entries(input).map(([key, item]) => `<member><name>${xml(key)}</name>${value(item)}</member>`).join('') + '</struct>'
    : '<string>' + xml(input) + '</string>'}</value>`;
  const body = `<?xml version="1.0"?><methodCall><methodName>samp.webhub.${method}</methodName><params>${params.map(item => '<param>' + value(item) + '</param>').join('')}</params></methodCall>`;
  const response = await fetch('http://127.0.0.1:21012/', { method: 'POST', body, signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`SAMP hub returned HTTP ${response.status}.`);
  const document = new DOMParser().parseFromString(await response.text(), 'application/xml');
  const fault = document.querySelector('fault, parsererror');
  if (fault) throw new Error(fault.textContent.trim());
  return document;
}

export async function sendSamp(table) {
  const response = await rpc('register', { 'samp.name': 'Sourcefate' });
  const key = [...response.querySelectorAll('member')].find(member => member.querySelector('name').textContent === 'samp.private-key')?.querySelector('string')?.textContent;
  if (!key) throw new Error('No private key returned by the SAMP hub.');
  try {
    const result = await rpc('notifyAll', key, { 'samp.mtype': 'table.load.votable',
      'samp.params': { name: 'Sourcefate selection', url: 'data:application/x-votable+xml;charset=utf-8,' + encodeURIComponent(table) } });
    if (!result.querySelector('array data value')) throw new Error('No desktop client subscribed to VOTable messages.');
  } finally {
    await rpc('unregister', key).catch(() => {});
  }
}
