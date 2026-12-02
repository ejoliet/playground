// AIDEV-NOTE Keep the SVG plot and the pointer overlay on the same fixed axes.
const tickText = value => value === -6 ? '≤−6' : value === 6 ? '≥6' : String(value);
const bar = (name, fill) => ({ x1: 'left', x2: 'right', y: name, fill, insetLeft: .5, insetRight: .5 });
const line = { x: 'x', y: 'y', stroke: 'var(--muted)', strokeWidth: 1, strokeDasharray: [4, 4] };

export async function plotter() {
  try {
    const vg = await import('vgplot');
    return {
      mode: 'mosaic',
      draw: ({ width, height, top, bins, reference }) => vg.plot(
        vg.width(width), vg.height(height), vg.marginLeft(31), vg.marginRight(9), vg.marginTop(14), vg.marginBottom(36),
        vg.xDomain([-6, 6]), vg.yDomain([0, top]), vg.xTicks([-6, -3, 0, 3, 6]), vg.xTickFormat(tickText),
        vg.yTicks(3), vg.xLabel('Δ / combined error'), vg.yLabel(null),
        vg.rectY(bins, bar('count', 'var(--line)')),
        vg.rectY(bins, bar('highlighted', 'var(--accent)')),
        vg.line(reference, line),
      ),
    };
  } catch {
    try {
      const Plot = await import('plot');
      return {
        mode: 'observable',
        draw: ({ width, height, top, bins, reference }) => Plot.plot({
          width, height, marginLeft: 31, marginRight: 9, marginTop: 14, marginBottom: 36,
          x: { domain: [-6, 6], ticks: [-6, -3, 0, 3, 6], tickFormat: tickText, label: 'Δ / combined error' },
          y: { domain: [0, top], ticks: 3, label: null },
          marks: [Plot.rectY(bins, bar('count', 'var(--line)')), Plot.rectY(bins, bar('highlighted', 'var(--accent)')),
            Plot.line(reference, line)],
        }),
      };
    } catch {
      return null;
    }
  }
}
