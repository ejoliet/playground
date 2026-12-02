import { components, insideCone, sourceId } from './graph.js';
import { changes } from './delta.js';

export const classes = ['kept', 'renumbered', 'split', 'merged', 'ambiguous', 'vanished', 'appeared'];
export const flagNames = ['id_trap', 'demoted', 'no_pm', 'model_changed'];

export function analyze(data, cone, rule) {
  if (!['nearest', 'verified-probable'].includes(rule)) throw new Error('Missing verified primary-link rule.');
  const catalog = data.meta?.linkScope === 'selected' ? { ...data, bAll: [] } : data;
  const { result, newer } = components(catalog);
  for (const id of data.meta?.sameIds ?? []) newer.add(sourceId(id));
  return result.filter(part => insideCone(part, cone)).map(part => {
    const { a, b, links } = part;
    let kind;
    if (!a.length) kind = 'appeared';
    else if (!b.length) kind = 'vanished';
    else if (a.length === 1 && b.length === 1) kind = a[0].id === b[0].id ? 'kept' : 'renumbered';
    else if (a.length === 1) kind = 'split';
    else if (b.length === 1) kind = 'merged';
    else kind = 'ambiguous';

    const primary = new Map();
    for (const edge of links) {
      if (rule === 'verified-probable' && edge.probable !== true) continue;
      if (rule === 'nearest' && !Number.isFinite(edge.angular_distance)) continue;
      const current = primary.get(edge.a_id);
      if (!current || (rule === 'nearest' && edge.angular_distance < current[0].angular_distance)) primary.set(edge.a_id, [edge]);
      else if (rule === 'verified-probable' || edge.angular_distance === current[0].angular_distance) current.push(edge);
    }
    const traps = a.filter(row => {
      const candidates = primary.get(row.id) ?? [];
      // AIDEV-NOTE A tied nearest match cannot identify which equal-ID row is wrong.
      if (rule === 'nearest' && candidates.length > 1) return false;
      // ESA's cuts can reject every candidate. A lack of positive evidence is not an ID trap.
      if (rule === 'verified-probable' && !candidates.length) return false;
      return newer.has(row.id) && !candidates.some(edge => edge.b_id === row.id);
    }).map(row => row.id);
    const flags = [];
    if (traps.length) flags.push('id_trap');
    if (links.length && b.some(row => row.demoted)) flags.push('demoted');
    if (links.some(edge => edge.propagated === false)) flags.push('no_pm');
    const delta = changes(part);
    if (delta && a[0].model != null && b[0].model != null && a[0].model !== b[0].model) flags.push('model_changed');
    return { ...part, kind, flags, traps, delta };
  });
}

export function summarize(parts) {
  const result = { a: 0, b: 0, bAll: 0, id_trap: 0, ...Object.fromEntries(classes.map(kind => [kind, 0])) };
  for (const part of parts) {
    result.a += part.a.length;
    result.b += part.b.filter(row => !row.demoted).length;
    result.bAll += part.b.filter(row => row.demoted).length;
    result[part.kind]++;
    result.id_trap += part.traps.length;
  }
  return result;
}
