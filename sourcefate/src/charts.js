import { classes } from './classify.js';
import { quantities } from './delta.js';
import { palette } from './palette.js';

export const labels = { parallax: 'Parallax', pmra: 'Proper motion in RA', pmdec: 'Proper motion in Dec' };
const ns = 'http://www.w3.org/2000/svg';
function svg(tag, attributes, text) {
  const node = document.createElementNS(ns, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
}

export function ribbon(element, parts, releases, hover, select) {
  const counts = Object.fromEntries(classes.map(kind => [kind, 0]));
  for (const part of parts) counts[part.kind]++;
  const present = classes.filter(kind => counts[kind]);
  const graph = svg('svg', { viewBox: '0 0 640 192', role: 'img', 'aria-label': 'Fate ribbons. Select classes with the buttons below.' });
  const actions = document.createElement('div');
  actions.className = 'ribbon-buttons';
  graph.append(svg('text', { x: 34, y: 18, fill: 'var(--muted)', 'font-size': 15 }, releases[0]));
  graph.append(svg('text', { x: 606, y: 18, fill: 'var(--muted)', 'font-size': 15, 'text-anchor': 'end' }, releases[1]));
  let y = 36;
  const gap = 5;
  const height = 137;
  const base = Math.min(6, height / (present.length || 1));
  const remaining = height - base * present.length - gap * (present.length - 1);
  for (const kind of present) {
    const number = counts[kind];
    const h = base + remaining * number / parts.length;
    const left = kind === 'appeared' ? y + h / 2 : y;
    const right = kind === 'vanished' ? y + h / 2 : y;
    const bottomLeft = kind === 'appeared' ? left : left + h;
    const bottomRight = kind === 'vanished' ? right : right + h;
    const path = svg('path', { d: `M 47 ${left} C 250 ${left} 390 ${right} 593 ${right}
      L 593 ${bottomRight} C 390 ${bottomRight} 250 ${bottomLeft} 47 ${bottomLeft} Z`,
      fill: palette[kind].color, opacity: .72, 'data-kind': kind });
    path.append(svg('title', {}, `${kind}: ${number.toLocaleString()}`));
    path.onpointerenter = () => hover(kind);
    path.onpointerleave = () => hover(null);
    path.onclick = () => select(kind);
    graph.append(path);
    const leftStroke = kind === 'appeared' ? 'var(--line)' : palette[kind].color;
    const rightStroke = kind === 'vanished' ? 'var(--line)' : palette[kind].color;
    graph.append(svg('rect', { x: 34, y: left, width: 10, height: Math.max(2, bottomLeft - left), fill: leftStroke }));
    graph.append(svg('rect', { x: 596, y: right, width: 10, height: Math.max(2, bottomRight - right), fill: rightStroke }));
    y += h + gap;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.kind = kind;
    button.textContent = `${palette[kind].mark} ${kind} · ${number.toLocaleString()}`;
    button.onclick = () => select(kind);
    button.onfocus = () => hover(kind);
    button.onblur = () => hover(null);
    actions.append(button);
  }
  if (!present.length) actions.textContent = 'No components in this field.';
  element.replaceChildren(graph, actions);
  return filter => {
    for (const item of element.querySelectorAll('[data-kind]')) {
      const active = !filter || item.dataset.kind === filter;
      if (item.tagName === 'BUTTON') item.setAttribute('aria-pressed', String(Boolean(filter && active)));
      else item.setAttribute('opacity', active ? .8 : .22);
    }
  };
}

function context(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const scale = Math.min(2, devicePixelRatio);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = '11px ui-monospace, monospace';
  const style = getComputedStyle(canvas);
  return { ctx, width, height, muted: style.getPropertyValue('--muted'), line: style.getPropertyValue('--line'), accent: style.getPropertyValue('--accent') };
}

export function histograms(element, parts, select, database) {
  const observers = [];
  const draws = [];
  const adapters = [];
  let connected = true;
  element.replaceChildren();
  for (const key of quantities) {
    const card = document.createElement('div');
    card.className = 'plot-card pull';
    const title = document.createElement('h3');
    title.textContent = labels[key];
    const stack = document.createElement('div');
    stack.className = 'pull-stack';
    const visual = document.createElement('div');
    visual.className = 'pull-visual';
    visual.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    stack.append(visual, canvas);
    canvas.setAttribute('aria-label', `${labels[key]} pull histogram from −6 to +6.`);
    const controls = document.createElement('div');
    controls.className = 'controls';
    for (const [name, min, max] of [['≤ −2', -Infinity, -2], ['≥ +2', 2, Infinity]]) {
      const button = document.createElement('button');
      button.textContent = name;
      button.type = 'button';
      button.onclick = () => select({ key, min, max });
      controls.append(button);
    }
    card.append(title, stack, controls);
    element.append(card);
    const bins = 25;
    const values = parts.map(part => part.delta?.[key]?.z).filter(Number.isFinite);
    const bin = value => Math.max(0, Math.min(bins - 1, Math.floor((value + 6) * bins / 12)));
    const counts = Array(bins).fill(0);
    for (const value of values) counts[bin(value)]++;
    const reference = value => values.length * (12 / bins) * Math.exp(-.5 * value ** 2) / Math.sqrt(2 * Math.PI);
    const top = Math.ceil(Math.max(1, reference(0), ...counts));
    const ref = Array.from({ length: 61 }, (_, i) => {
      const x = -6 + 12 * i / 60;
      return { x, y: reference(x) };
    });
    let renderer, previous = '';
    adapters.push((plot, countsFromSQL) => {
      if (counts.some((count, index) => count !== (countsFromSQL[index] ?? 0))) return;
      renderer = values.length ? plot : null;
      draw();
    });
    let filter = () => true, selected, activeBrush, start;
    const margin = 31;
    function draw() {
      const { ctx, width, height, muted, line, accent } = context(canvas);
      if (!width) return;
      const w = width - margin - 9, h = height - 36;
      const x = value => margin + (value + 6) / 12 * w;
      const y = value => h - value / top * (h - 14);
      const highlighted = Array(bins).fill(0);
      for (const part of parts) {
        const value = part.delta?.[key]?.z;
        if (filter(part) && Number.isFinite(value)) highlighted[bin(value)]++;
      }
      if (renderer) {
        const signature = [width, height, ...highlighted].join(',');
        if (signature !== previous) {
          const data = counts.map((count, index) => ({
            left: index * 12 / bins - 6, right: (index + 1) * 12 / bins - 6,
            count, highlighted: highlighted[index],
          }));
          try {
            visual.replaceChildren(renderer.draw({ width, height, top, bins: data, reference: ref }));
            visual.dataset.renderer = renderer.mode;
            previous = signature;
          } catch {
            renderer = null;
            visual.replaceChildren();
          }
        }
      }
      if (!renderer) {
        ctx.strokeStyle = line;
        ctx.beginPath();
        ctx.moveTo(margin, 13); ctx.lineTo(margin, h); ctx.lineTo(width - 9, h);
        ctx.stroke();
        ctx.fillStyle = muted;
        ctx.textAlign = 'right';
        ctx.fillText(Math.ceil(top).toLocaleString(), margin - 3, 16);
        ctx.fillText('0', margin - 3, h);
        ctx.textAlign = 'center';
        for (const tick of [-6, -3, 0, 3, 6]) ctx.fillText(tick === -6 ? '≤−6' : tick === 6 ? '≥6' : String(tick), x(tick), h + 17);
        ctx.fillText('Δ / combined error', margin + w / 2, h + 32);
        for (let i = 0; i < bins; i++) {
          const left = margin + i * w / bins + 1;
          ctx.fillStyle = line; ctx.fillRect(left, y(counts[i]), w / bins - 1, h - y(counts[i]));
          ctx.fillStyle = accent; ctx.fillRect(left, y(highlighted[i]), w / bins - 1, h - y(highlighted[i]));
        }
        ctx.strokeStyle = muted;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let i = 0; i <= 60; i++) {
          const value = -6 + 12 * i / 60;
          if (i === 0) ctx.moveTo(x(value), y(reference(value)));
          else ctx.lineTo(x(value), y(reference(value)));
        }
        ctx.stroke(); ctx.setLineDash([]);
      }
      activeBrush ??= null;
      if (activeBrush) {
        const from = Math.max(-6, activeBrush.min);
        const to = Math.min(6, activeBrush.max);
        ctx.fillStyle = accent;
        ctx.globalAlpha = .19; ctx.fillRect(x(from), 10, x(to) - x(from), h - 10); ctx.globalAlpha = 1;
      }
      const selectedZ = selected?.delta?.[key]?.z;
      if (Number.isFinite(selectedZ)) {
        ctx.strokeStyle = accent;
        const mark = x(Math.max(-6, Math.min(6, selectedZ)));
        ctx.beginPath(); ctx.moveTo(mark, 8); ctx.lineTo(mark, h); ctx.stroke();
      }
      if (!values.length) {
        ctx.fillStyle = muted;
        ctx.fillText('No paired measurements', margin + w / 2, h / 2);
      }
    }
    function coordinate(event) {
      const bounds = canvas.getBoundingClientRect();
      return Math.min(6, Math.max(-6, 12 * (event.clientX - bounds.left - margin) / (bounds.width - margin - 9) - 6));
    }
    canvas.onpointerdown = event => {
      if (!values.length) return;
      start = coordinate(event);
      canvas.setPointerCapture(event.pointerId);
    };
    const brush = event => {
      const end = coordinate(event);
      const min = Math.min(start, end), max = Math.max(start, end);
      return { key, min: min === -6 ? -Infinity : min, max: max === 6 ? Infinity : max };
    };
    canvas.onpointermove = event => { if (start !== undefined) { activeBrush = brush(event); draw(); } };
    canvas.onpointerup = event => {
      if (start === undefined) return;
      const extent = brush(event);
      start = undefined;
      select(extent.max - extent.min > .06 ? extent : null);
    };
    canvas.onpointercancel = () => { start = undefined; activeBrush = null; draw(); };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    observers.push(observer);
    draws.push((match, part, extent) => {
      filter = match; selected = part; activeBrush = extent?.key === key ? extent : null; draw();
    });
  }
  // AIDEV-NOTE Load optional SVG libraries only when the plots are near the viewport.
  const nearby = new IntersectionObserver(async entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    nearby.disconnect();
    try {
      const { plotter } = await import('./pull-renderer.js');
      const bars = quantities.map(key => `SELECT '${key}' AS quantity, ${key}_z AS pull FROM events`).join(' UNION ALL ');
      const [plot, data] = await Promise.all([plotter(), database.sql(`
        SELECT quantity, CAST(greatest(0, least(24, floor((pull + 6) * 25 / 12))) AS INTEGER) AS bin,
          CAST(count(*) AS INTEGER) AS n
        FROM (${bars}) WHERE pull IS NOT NULL AND isfinite(pull) GROUP BY 1, 2
      `)]);
      if (!plot || !connected) return;
      quantities.forEach((key, index) => adapters[index](plot,
        Object.fromEntries(data.rows.filter(row => row.quantity === key).map(row => [row.bin, row.n]))));
    } catch {}
  }, { rootMargin: '240px' });
  nearby.observe(element);
  return {
    update(match, selected, brush) { draws.forEach(draw => draw(match, selected, brush)); },
    close() {
      connected = false;
      nearby.disconnect();
      observers.forEach(observer => observer.disconnect());
    },
  };
}

function extent(values) {
  let lo = Infinity, hi = -Infinity;
  for (const value of values) { lo = Math.min(lo, value); hi = Math.max(hi, value); }
  if (!values.length) return [0, 1];
  const pad = (hi - lo || 1) * .06;
  return [lo - pad, hi + pad];
}

export function cmdChart(canvas, choose) {
  let data = [], filter = () => true, selection, fraction = 1, positions = [];
  let colorRange, magnitudeRange;
  function draw() {
    const { ctx, width, height, muted, line, accent } = context(canvas);
    if (!width || !colorRange) return;
    const left = 46, top = 14, right = width - 14, bottom = height - 41;
    const x = value => left + (value - colorRange[0]) / (colorRange[1] - colorRange[0]) * (right - left);
    const y = value => top + (value - magnitudeRange[0]) / (magnitudeRange[1] - magnitudeRange[0]) * (bottom - top);
    const scale = (domain, index) => domain[0] + index * (domain[1] - domain[0]) / 4;
    ctx.fillStyle = muted; ctx.strokeStyle = line;
    for (let i = 0; i < 5; i++) {
      const mag = scale(magnitudeRange, i), color = scale(colorRange, i);
      ctx.textAlign = 'right'; ctx.fillText(mag.toFixed(1), left - 5, y(mag) + 4);
      ctx.textAlign = 'center'; ctx.fillText(color.toFixed(1), x(color), bottom + 16);
      ctx.beginPath(); ctx.moveTo(left, y(mag)); ctx.lineTo(right, y(mag)); ctx.stroke();
    }
    ctx.fillText('BP − RP (mag)', (left + right) / 2, height - 7);
    ctx.save(); ctx.translate(10, (top + bottom) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('G (mag)', 0, 0); ctx.restore();
    positions = [];
    for (const part of data) {
      const [a, b] = [part.a[0], part.b[0]];
      const x1 = x(a.color), x2 = x(b.color), y1 = y(a.g), y2 = y(b.g);
      const cx = x1 + fraction * (x2 - x1), cy = y1 + fraction * (y2 - y1);
      const selected = part.key === selection, active = filter(part);
      ctx.strokeStyle = ctx.fillStyle = selected ? accent : palette[part.kind].color;
      ctx.globalAlpha = selected ? 1 : active ? .55 : .09;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, selected ? 4 : 1.7, 0, Math.PI * 2);
      if (selected) ctx.stroke(); else ctx.fill();
      if (active) positions.push({ x: cx, y: cy, key: part.key });
    }
    ctx.globalAlpha = 1;
    if (!data.length) ctx.fillText('No pairs with colour and G in both releases', (left + right) / 2, (top + bottom) / 2);
  }
  new ResizeObserver(draw).observe(canvas);
  canvas.onclick = event => {
    const box = canvas.getBoundingClientRect();
    let nearest, limit = 12;
    for (const point of positions) {
      const distance = Math.hypot(point.x - event.clientX + box.left, point.y - event.clientY + box.top);
      if (distance < limit) { nearest = point; limit = distance; }
    }
    if (nearest) choose(nearest.key);
  };
  return {
    load(parts) {
      data = parts.filter(p => p.delta && [p.a[0].g, p.b[0].g, p.a[0].color, p.b[0].color].every(Number.isFinite));
      colorRange = extent(data.flatMap(p => [p.a[0].color, p.b[0].color]));
      magnitudeRange = extent(data.flatMap(p => [p.a[0].g, p.b[0].g]));
      draw();
    },
    update(match, selected) { filter = match; selection = selected; draw(); },
    morph(value) { fraction = value; draw(); },
  };
}
