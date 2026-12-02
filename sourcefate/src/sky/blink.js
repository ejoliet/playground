import { palette, rgb } from '../palette.js';
import { webgl } from './webgl.js';

function canvas2D(canvas) {
  const context = canvas.getContext('2d');
  return (points, ratio) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of points) {
      const r = p.size * ratio / 2;
      context.font = `${p.size * ratio}px monospace`;
      context.textBaseline = 'middle';
      context.textAlign = 'center';
      context.fillStyle = p.color;
      context.globalAlpha = p.alpha;
      if (p.shape === 0) {
        context.beginPath();
        context.arc(p.x, p.y, r * .75, 0, 2 * Math.PI);
        context.fill();
      } else context.fillText(p.mark, p.x, p.y);
    }
    context.globalAlpha = 1;
  };
}

const rad = Math.PI / 180;
function gnomonic(ra, dec, center) {
  const delta = (ra - center.ra) * rad;
  const sin = Math.sin(dec * rad), cos = Math.cos(dec * rad);
  const sin0 = Math.sin(center.dec * rad), cos0 = Math.cos(center.dec * rad);
  const z = sin0 * sin + cos0 * cos * Math.cos(delta);
  return [-cos * Math.sin(delta) / z, (cos0 * sin - sin0 * cos * Math.cos(delta)) / z];
}

export function blink(initial, click) {
  let canvas = initial;
  let renderer;
  try { renderer = webgl(canvas); } catch {
    canvas = canvas.cloneNode();
    initial.replaceWith(canvas);
  }
  canvas.dataset.renderer = renderer ? 'webgl2' : 'canvas2d';
  renderer ??= canvas2D(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const styles = Object.fromEntries(Object.entries(palette).map(([kind, item]) => [kind, { ...item, rgb: rgb(item.color) }]));
  let points = [], model = [], fraction = 0, lastFlip = -Infinity, raf = 0, queued = 0;
  let filter = () => true, selected, cone, projection, displayed, ratio;

  function project(ra, dec) {
    if (projection) {
      const p = projection(ra, dec);
      if (p?.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) return [p[0] * ratio, p[1] * ratio];
    }
    const [x, y] = gnomonic(ra, dec, cone);
    const radius = Math.min(canvas.width, canvas.height) * .44 / Math.tan(cone.radius * rad);
    return [canvas.width / 2 + radius * x, canvas.height / 2 - radius * y];
  }

  function draw() {
    if (!cone) return;
    ratio = Math.min(2, devicePixelRatio);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    points = [];
    for (const { part, left, right, style } of model) {
      const highlight = part.key === selected;
      const active = filter(part);
      const size = highlight ? 12 : part.kind === 'kept' ? 3.8 : 7;
      const alpha = active ? part.kind === 'kept' ? .63 : .94 : .09;
      const add = (a, b, opacity) => {
        if (opacity < .012) return;
        const start = project(a.ra, a.dec);
        const end = a === b ? start : project(b.ra, b.dec);
        points.push({ ...style, alpha: opacity * (highlight ? 1 : alpha), shape: highlight ? 6 : style.shape,
          mark: highlight ? '○' : style.mark, size, key: part.key,
          x: start[0] + fraction * (end[0] - start[0]), y: start[1] + fraction * (end[1] - start[1]) });
      };
      if (left.length === 1 && right.length) {
        if (right.length > 1) {
          add(left[0], right[0], 1);
          for (const row of right.slice(1)) add(left[0], row, fraction);
        } else add(left[0], right[0], 1);
      } else if (right.length === 1 && left.length) {
        add(left[0], right[0], 1);
        for (const row of left.slice(1)) add(row, right[0], 1 - fraction);
      } else {
        for (const row of left) add(row, row, 1 - fraction);
        for (const row of right) add(row, row, fraction);
      }
    }
    renderer(points, ratio);
  }

  function move(target, onStart) {
    clearTimeout(queued);
    if (target === displayed) return;
    const delay = Math.max(0, 510 - (performance.now() - lastFlip));
    queued = setTimeout(() => {
      lastFlip = performance.now();
      displayed = target;
      onStart();
      cancelAnimationFrame(raf);
      if (reduced.matches) {
        fraction = target;
        draw();
        return;
      }
      const from = fraction;
      const animate = now => {
        const t = Math.min(1, (now - lastFlip) / 320);
        fraction = from + (target - from) * (t * t * (3 - 2 * t));
        draw();
        if (t < 1) raf = requestAnimationFrame(animate);
      };
      raf = requestAnimationFrame(animate);
    }, delay);
  }

  const observer = new ResizeObserver(draw);
  let gpu;
  const pick = event => {
    const { left, top } = canvas.getBoundingClientRect();
    const x = (event.clientX - left) * ratio;
    const y = (event.clientY - top) * ratio;
    let closest, distance = 14 * ratio;
    for (const point of points) {
      const candidate = Math.hypot(point.x - x, point.y - y);
      if (point.alpha > .12 && candidate < distance) {
        closest = point.key;
        distance = candidate;
      }
    }
    if (closest) click(closest);
  };

  function watch() {
    observer.disconnect();
    observer.observe(canvas);
    canvas.onclick = pick;
    canvas.onwebglcontextrestored = () => { renderer = webgl(canvas); draw(); };
    canvas.onwebglcontextlost = event => event.preventDefault();
  }
  watch();

  async function useGPU(onLoss) {
    if (!navigator.gpu || gpu) return false;
    const replacement = canvas.cloneNode();
    const { webgpu } = await import('./webgpu.js');
    const next = await webgpu(replacement);
    const previous = canvas;
    const drawPrevious = renderer;
    replacement.dataset.renderer = 'webgpu';
    const fallback = () => {
      if (gpu !== next) return;
      gpu = null;
      canvas.replaceWith(previous);
      canvas = previous;
      renderer = drawPrevious;
      watch();
      draw();
    };
    gpu = next;
    canvas.replaceWith(replacement);
    canvas = replacement;
    renderer = next.draw;
    watch();
    try { draw(); } catch (error) { fallback(); next.close(); throw error; }
    next.lost.then(info => {
      if (gpu !== next) return;
      fallback();
      onLoss(info.message || 'The WebGPU device was lost.');
    });
    return true;
  }

  return {
    get canvas() { return canvas; }, move, useGPU,
    load(parts, field) {
      cone = field;
      if (!cone) {
        const row = parts.find(part => part.a.length || part.b.length);
        const anchor = row?.a[0] ?? row?.b[0];
        cone = { ra: anchor?.ra ?? 0, dec: anchor?.dec ?? 0, radius: .05 };
      }
      model = parts.map(part => ({ part, left: part.a, right: part.b, style: styles[part.kind] }));
      draw();
    },
    highlight(nextFilter, key) { filter = nextFilter; selected = key; draw(); },
    setProjection(value) { projection = value; draw(); },
    snapshot() {
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#0a1018';
      ctx.fillRect(0, 0, out.width, out.height);
      // Draw in the same task to capture the current WebGPU swap-chain texture.
      if (gpu) draw();
      ctx.drawImage(canvas, 0, 0);
      return out;
    },
  };
}
