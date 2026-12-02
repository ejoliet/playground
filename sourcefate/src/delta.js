export const quantities = ['parallax', 'pmra', 'pmdec'];
const subtract = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? b - a : null;

export function changes(part) {
  if (part.a.length !== 1 || part.b.length !== 1) return null;
  const [a] = part.a;
  const [b] = part.b;
  const link = part.links[0];
  const result = Object.fromEntries(quantities.map(key => {
    const delta = subtract(a[key], b[key]);
    const e1 = a[key + '_error'];
    const e2 = b[key + '_error'];
    const error = Number.isFinite(e1) && Number.isFinite(e2) && e1 >= 0 && e2 >= 0 ? Math.hypot(e1, e2) : null;
    return [key, { delta, error, z: delta !== null && error > 0 ? delta / error : null }];
  }));
  return { ...result, ruwe: subtract(a.ruwe, b.ruwe), color: subtract(a.color, b.color), g: subtract(a.g, b.g),
    angular_distance: link.angular_distance ?? null, magnitude_difference: link.magnitude_difference ?? null };
}

export function mostChanged(parts) {
  const score = part => Math.max(...quantities.map(key => Number.isFinite(part.delta?.[key]?.z) ? Math.abs(part.delta[key].z) : -Infinity));
  return parts.filter(part => !part.flags.includes('no_pm') && score(part) > -Infinity)
    .sort((a, b) => score(b) - score(a) || a.key.localeCompare(b.key));
}
