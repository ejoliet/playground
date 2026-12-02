export function sourceId(value) {
  if (typeof value !== 'string' && typeof value !== 'bigint') throw new TypeError('Gaia IDs require strings or BigInt.');
  const id = String(value);
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) throw new RangeError('Invalid Gaia source ID.');
  return id;
}

export function components({ a, b, bAll = [], links }) {
  const nodes = new Map();
  for (const [side, rows] of [['a', a], ['b', bAll], ['b', b]]) {
    for (const row of rows) {
      const id = sourceId(row.id);
      nodes.set(side + id, { side, row: { ...row, id }, edges: [] });
    }
  }
  for (const link of links) {
    const aId = sourceId(link.a_id);
    const bId = sourceId(link.b_id);
    const left = nodes.get('a' + aId);
    const right = nodes.get('b' + bId);
    if (!left || !right) throw new Error('Pack has a link with a missing endpoint.');
    const edge = { ...link, a_id: aId, b_id: bId };
    left.edges.push([right, edge]);
    right.edges.push([left, edge]);
  }
  const seen = new Set();
  const result = [];
  for (const node of nodes.values()) {
    if (seen.has(node)) continue;
    const part = { a: [], b: [], links: [] };
    const pending = [node];
    seen.add(node);
    while (pending.length) {
      const current = pending.pop();
      part[current.side].push(current.row);
      for (const [other, edge] of current.edges) {
        if (current.side === 'a') part.links.push(edge);
        if (!seen.has(other)) {
          seen.add(other);
          pending.push(other);
        }
      }
    }
    part.a.sort((left, right) => left.id < right.id ? -1 : 1);
    part.b.sort((left, right) => left.id < right.id ? -1 : 1);
    part.key = part.a.length ? 'a' + part.a[0].id : 'b' + part.b[0].id;
    result.push(part);
  }
  return { result, newer: new Set([...b, ...bAll].map(row => sourceId(row.id))) };
}

const rad = Math.PI / 180;
const vector = (ra, dec) => [Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad)];

export function insideCone(part, cone) {
  if (!cone) return true;
  const sum = [0, 0, 0];
  for (const row of [...part.a, ...part.b]) {
    if (!Number.isFinite(row.ra) || !Number.isFinite(row.dec)) throw new Error('Component position missing.');
    vector(row.ra, row.dec).forEach((value, index) => { sum[index] += value; });
  }
  const center = vector(cone.ra, cone.dec);
  return center.reduce((dot, val, i) => dot + val * sum[i], 0) >= Math.hypot(...sum) * Math.cos(cone.radius * rad);
}
