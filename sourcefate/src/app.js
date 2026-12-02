import { $, releaseStatus, showTicker } from './ticker.js';
import { loadField } from './field.js';
import { startEngine, savedQueries } from './engine.js';
import { pairs } from './pairs/index.js';
import { classes } from './classify.js';
import { quantities, mostChanged } from './delta.js';
import { sourceId } from './graph.js';
import { palette } from './palette.js';
import { blink } from './sky/blink.js';
import { ribbon, histograms, cmdChart, labels } from './charts.js';
import { readState, stateURL } from './state.js';
import { archive, csv, save, sendSamp, votable } from './export.js';
import { installTooltips, tooltip } from './tooltips.js';

const flags = {
  id_trap: 'The equal ID exists in the comparison scope and fails the primary-link rule',
  demoted: 'Linked source is present only in the all-source tables',
  no_pm: 'At least one link reports no proper-motion propagation',
  model_changed: 'The mapped astrometric model differs between releases',
};
const kindCopy = {
  kept: 'The published link is consistent with a one-to-one record that retained its identifier.',
  renumbered: 'The published link is consistent with a one-to-one record whose identifier changed.',
  split: 'One older record has published links to several newer records.',
  merged: 'Several older records have published links to one newer record.',
  ambiguous: 'The published links connect several records in both releases.',
  vanished: 'No newer counterpart is listed in the queried neighbourhood graph.',
  appeared: 'No older counterpart is listed in the queried neighbourhood graph.',
};
const lookupColumns = ['older_id', 'newer_ids', 'class', 'flags', ...quantities.flatMap(key => ['delta_' + key, 'z_' + key])];
const fmt = value => value == null ? '—' : typeof value === 'number' ? String(Number(value.toPrecision(5))) : String(value);
const signed = value => value == null ? '—' : (value > 0 ? '+' : '') + fmt(value);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function el(name, content, parent) {
  const node = document.createElement(name);
  if (content != null) node.textContent = content;
  parent?.append(node);
  return node;
}

function table(element, columns, data, describe, render) {
  const view = el('table');
  const head = el('tr', null, el('thead', null, view));
  for (const column of columns) {
    const cell = el('th', column, head);
    cell.scope = 'col';
    tooltip(cell, describe?.(column));
  }
  const body = el('tbody', null, view);
  for (const row of data) {
    const line = el('tr', null, body);
    for (const column of columns) {
      const cell = el('td', null, line);
      if (!render?.(cell, column, row)) cell.textContent = fmt(row[column]);
      if (cell.title) tooltip(cell, cell.title);
    }
  }
  element.replaceChildren(view);
}

function columnTooltip(column, fallback = '') {
  if (!column) return fallback;
  return [column.description, `Unit: ${column.unit || '—'}`, `UCD: ${column.ucd || '—'}`].filter(Boolean).join('\n');
}

function displayedQueries(meta, mode) {
  const list = meta?.queries ?? [];
  const matches = mode === 'all' ? list : mode === 'measurements'
    ? list.filter(row => /cone \(|records/.test(row.purpose))
    : list.filter(row => row.purpose.includes(mode));
  return matches.length ? matches.map(row => `-- ${row.purpose} · ${row.utc} · ${row.rows} rows
-- ${row.endpoint}
${row.adql}`).join('\n\n') : 'No archive query recorded for this panel.';
}

const fieldCommand = pair => `uv run sourcefate-fetch schema --pair ${pair}\nuv run sourcefate-fetch field`;
const lookupCommand = pair => `uv run sourcefate-fetch schema --pair ${pair}\nuv run sourcefate-fetch ids your-ids.txt --pair ${pair} --out id-results`;
const bindingOption = pair => pair === 'dr3-dr4' ? ' --bindings schema/dr4-bindings.json' : '';

function errorBar(cell, value) {
  if (!value || !Number.isFinite(value.delta) || !Number.isFinite(value.error)) return;
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 0 64 14');
  node.setAttribute('class', 'error-bar');
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', `Delta ${signed(value.delta)} plus or minus ${fmt(value.error)}. Vertical tick marks zero.`);
  const extent = Math.abs(value.delta) + 1.12 * value.error || 1;
  const x = number => 32 + 29 * number / extent;
  for (const [x1, x2, y1, y2, color] of [
    [32, 32, 2, 12, 'var(--muted)'],
    [x(value.delta - value.error), x(value.delta + value.error), 7, 7, 'var(--accent)'],
    [x(value.delta), x(value.delta), 4, 10, 'var(--accent)'],
  ]) {
    const line = document.createElementNS(node.namespaceURI, 'line');
    for (const [key, coord] of Object.entries({ x1, x2, y1, y2, stroke: color })) line.setAttribute(key, coord);
    node.append(line);
  }
  cell.append(node);
}

function lineage(part, meta, releases) {
  const card = $('lineage-card');
  card.replaceChildren();
  if (!part) {
    el('p', 'No component matches this selection.', card);
    $('lineage-query').textContent = '';
    return;
  }
  el('h3', `${palette[part.kind].mark} ${part.kind[0].toUpperCase() + part.kind.slice(1)}`, card);
  el('p', kindCopy[part.kind], card);
  if (meta.linkScope === 'selected' && part.links.length) {
    const accepted = part.links.filter(edge => edge.probable === true).length;
    el('p', `${accepted} of ${part.links.length} candidate links meet ESA’s probable-match criteria.`, card);
  }
  const ids = el('dl', null, card);
  ids.className = 'ids-pair';
  for (const [index, rows] of [part.a, part.b].entries()) {
    const group = el('div', null, ids);
    el('dt', releases[index], group);
    if (!rows.length) el('dd', '—', group);
    for (const row of rows) el('dd', row.id, group).title = columnTooltip(meta.columns?.[index ? 'b' : 'a']?.id);
  }
  if (part.flags.length) {
    const list = el('p', null, card);
    list.className = 'flags';
    part.flags.forEach((name, index) => {
      if (index) list.append(' · ');
      el('abbr', name, list).title = flags[name];
    });
  }
  const keys = [...quantities, 'g', 'color', 'ruwe', 'model'];
  const fieldLabels = { ...labels, color: 'BP − RP', g: 'G magnitude', ruwe: 'RUWE', model: 'Astrometric model' };
  const [a, b] = [part.a[0], part.b[0]];
  if (part.delta) {
    const values = [part.delta.parallax, part.delta.pmra, part.delta.pmdec];
    const headings = ['Quantity', releases[0], releases[1], 'Δ ± error', 'Pull'];
    const container = el('div', null, card);
    container.className = 'table-wrap';
    const rows = keys.filter(key => a[key] != null || b[key] != null).map(key => ({
      key, Quantity: fieldLabels[key], [releases[0]]: a[key], [releases[1]]: b[key],
      'Δ ± error': typeof part.delta[key] === 'object' ? part.delta[key]?.delta : part.delta[key], Pull: part.delta[key]?.z,
    }));
    table(container, headings, rows, null, (cell, column, row) => {
      const details = part.delta[row.key];
      if (column === 'Δ ± error') {
        cell.textContent = signed(row[column]) + (details?.error != null ? ' ± ' + fmt(details.error) : '');
        if (values.includes(details)) errorBar(cell, details);
        return true;
      }
      if (column === releases[0]) cell.title = columnTooltip(meta.columns?.a?.[row.key]);
      if (column === releases[1]) cell.title = columnTooltip(meta.columns?.[b.demoted ? 'bAll' : 'b']?.[row.key]);
      return false;
    });
    const residual = el('p', null, card);
    residual.className = 'caveat';
    const unit = meta.columns?.links?.angular_distance?.unit ?? 'archive units';
    const distance = el('abbr', `Position residual ${fmt(part.delta.angular_distance)} ${unit}`, residual);
    distance.title = columnTooltip(meta.columns?.links?.angular_distance);
    residual.append(' · ');
    const magnitudeLabel = meta.linkScope === 'selected' ? 'Published G difference (DR4 − DR3)' : 'Published release-to-release magnitude difference';
    el('abbr', `${magnitudeLabel} ${fmt(part.delta.magnitude_difference)}`, residual)
      .title = columnTooltip(meta.columns?.links?.magnitude_difference);
  }
  const query = [];
  for (const [role, rows] of [['a', part.a], ['b', part.b.filter(row => !row.demoted)], ['bAll', part.b.filter(row => row.demoted)]]) {
    const binding = meta.roles?.[role];
    if (rows.length && binding) query.push(`SELECT * FROM ${binding.table} WHERE ${binding.columns.id} IN (${rows.map(row => row.id).join(', ')});`);
  }
  const links = meta.roles?.links;
  if (links) {
    const conditions = [['a_id', part.a], ['b_id', part.b]].filter(([, rows]) => rows.length)
      .map(([alias, rows]) => `${links.columns[alias]} IN (${rows.map(row => row.id).join(', ')})`);
    query.push(`SELECT * FROM ${links.table} WHERE ${conditions.join(' OR ')};`);
  }
  $('lineage-query').textContent = [`-- ${meta.endpoint} · Pack generated ${meta.generated_at}`, ...query].join('\n\n');
}

function lookupRows(ids, index) {
  return ids.map(id => {
    const part = index.get(id);
    if (!part) return { older_id: id, class: 'outside loaded results' };
    const row = {
      older_id: id, newer_ids: part.b.map(item => item.id).join(' '), class: part.kind,
      flags: part.flags.filter(name => name !== 'id_trap' || part.traps.includes(id)).join(' '), key: part.key,
    };
    for (const key of quantities) {
      row['delta_' + key] = part.delta?.[key]?.delta;
      row['z_' + key] = part.delta?.[key]?.z;
    }
    return row;
  });
}

function decodedBrush(value) {
  const [key, lo, hi] = (value ?? '').split(',');
  const min = Number(lo), max = Number(hi);
  return quantities.includes(key) && min < max ? { key, min, max } : null;
}

export async function startApp({ state, field, pair, summary, tours, available }) {
  installTooltips();
  let parts = [], byKey = new Map(), byId = new Map(), ranked = [], data, database;
  let selected, kind, brush, hovered, hist, paintRibbon, overlay, loadNumber = 0;
  let side = 0, latched = 0, clipActive = false, resultRows = [];
  let releases = pairs[pair].releases;
  const sky = blink($('stars'), choose);
  const cmd = cmdChart($('cmd'), choose);

  function stateObject() {
    return {
      pair, field: field.id, ...(selected ? { source: selected } : {}),
      ...(kind ? { kind } : {}), ...(brush ? { z: [brush.key, brush.min, brush.max].join(',') } : {}),
      ...(side ? { release: String(side) } : {}),
    };
  }

  function updateURL() {
    if (!data || data.fromDrop) return;
    const url = new URL(location.href);
    url.search = new URLSearchParams(stateObject()).toString();
    url.hash = '';
    history.replaceState(null, '', url);
  }

  function matches(part) {
    const value = part.delta?.[brush?.key]?.z;
    return (!kind || part.kind === kind) && (!brush || (Number.isFinite(value) && value >= brush.min && value <= brush.max));
  }

  function refresh({ persist = true } = {}) {
    const filtered = parts.filter(matches);
    $('clear').disabled = !kind && !brush;
    $('selection-summary').textContent = kind || brush ? `${filtered.length.toLocaleString()} of ${parts.length.toLocaleString()} components selected` : '';
    if (!byKey.has(selected) || (byKey.get(selected) && !matches(byKey.get(selected)))) selected = filtered[0]?.key;
    const highlight = part => matches(part) && (!hovered || part.kind === hovered);
    sky.highlight(highlight, selected);
    cmd.update(highlight, selected);
    hist?.update(highlight, byKey.get(selected), brush);
    paintRibbon?.(hovered ?? kind);
    lineage(byKey.get(selected), data?.meta, releases);
    $('previous').disabled = $('next').disabled = filtered.length < 2;
    $('changed').disabled = !ranked.some(matches);
    if (persist) updateURL();
  }

  function choose(key) {
    if (!byKey.has(key)) return;
    if (!matches(byKey.get(key))) { kind = null; brush = null; }
    selected = key;
    if (document.startViewTransition && !reduced.matches && document.visibilityState === 'visible') {
      document.startViewTransition(() => refresh()).finished.catch(() => {});
    } else refresh();
  }

  function setSide(target) {
    sky.move(target, () => {
      side = target;
      $('sky-stamp').textContent = `${releases[side]} · J${pairs[pair].epochs[side].toFixed(1)}`;
      $('flip').textContent = 'Show ' + releases[1 - side];
      $('flip').setAttribute('aria-pressed', String(Boolean(side)));
      updateURL();
    });
  }

  function provenance() {
    $('provenance').textContent = `${data.meta.endpoint} · ${data.meta.generated_at} · ${data.meta.queries.length} queries · commit ${data.meta.tool_commit}`;
    for (const node of document.querySelectorAll('[data-queries]')) node.textContent = displayedQueries(data.meta, node.dataset.queries);
  }

  async function render(source, restore = {}) {
    const attempt = ++loadNumber;
    $('load-status').textContent = 'Loading and verifying field data…';
    $('explorer').hidden = true;
    $('run').disabled = $('share').disabled = true;
    $('sql-result').replaceChildren();
    $('sql-status').textContent = '';
    $('id-results').replaceChildren();
    $('exports').hidden = true;
    $('check-status').textContent = '';
    $('check-query').textContent = 'Loaded field queries will be shown here.';
    overlay?.remove(); overlay = null; sky.setProjection(null);
    database?.close(); database = null;
    let db;
    try {
      db = startEngine();
      database = db;
      const next = await loadField(source);
      if (attempt !== loadNumber) return;
      const result = await db.load(next);
      if (attempt !== loadNumber) return;
      data = { ...next, fromDrop: Boolean(source.files) };
      pair = data.meta.pair;
      releases = pairs[pair].releases;
      field = data.meta.field;
      summary = data.summary;
      parts = result;
      byKey = new Map(parts.map(part => [part.key, part]));
      byId = new Map(parts.flatMap(part => part.a.map(row => [row.id, part])));
      ranked = mostChanged(parts);
      selected = restore.source ?? ranked[0]?.key ?? parts[0]?.key;
      kind = classes.includes(restore.kind) ? restore.kind : null;
      brush = decodedBrush(restore.z);
      hovered = null;
      $('load-status').textContent = '';
      showTicker(summary, field, pair);
      $('release-status').textContent = releaseStatus(pair, available, data.fromDrop);
      $('scope-caveat').hidden = data.meta.linkScope !== 'selected';
      $('dr4-lineage-caveat').hidden = data.meta.linkScope !== 'selected';
      $('explorer').hidden = false;
      $('run').disabled = false;
      $('share').disabled = data.fromDrop;
      $('imagery').disabled = !data.meta.cone;
      $('imagery').textContent = 'Survey imagery';
      $('imagery').setAttribute('aria-pressed', 'false');
      $('sky-scale').textContent = data.meta.cone ? `Cone diameter ${(120 * field.radius).toFixed(1)}′ · ICRS` : 'Centred on first source';
      sky.load(parts, data.meta.cone);
      cmd.load(parts);
      $('morph-label').textContent = releases[1];
      $('morph').value = 100;
      cmd.morph(1);
      $('sky-legend').replaceChildren();
      for (const [name, style] of Object.entries(palette)) {
        const leg = el('span', null, $('sky-legend'));
        el('span', style.mark, leg);
        leg.append(name);
      }
      hist?.close();
      hist = histograms($('pulls'), parts, value => { brush = value; refresh(); }, db);
      paintRibbon = ribbon($('ribbon'), parts, releases, value => {
        hovered = value;
        const live = part => matches(part) && (!hovered || part.kind === hovered);
        sky.highlight(live, selected);
        cmd.update(live, selected);
        hist.update(live, byKey.get(selected), brush);
        paintRibbon(hovered ?? kind);
      }, value => {
        kind = kind === value ? null : value;
        hovered = null;
        refresh();
      });
      provenance();
      refresh({ persist: Boolean(restore.source || restore.kind || restore.z) });
      latched = restore.release === '1' ? 1 : 0;
      setSide(latched);
      if (data.meta.requestedIds?.length) {
        $('ids').value = data.meta.requestedIds.join('\n');
        showLookup(data.meta.requestedIds);
      }
    } catch (error) {
      db?.close();
      if (attempt !== loadNumber) return;
      data = undefined; parts = []; byKey.clear(); byId.clear();
      showTicker(null, field, pair);
      $('load-status').textContent = `Field could not be verified. ${error.message}`;
      throw error;
    }
  }

  $('flip').onclick = () => { latched = 1 - latched; setSide(latched); };
  $('hold').onpointerdown = event => { $('hold').setPointerCapture(event.pointerId); setSide(1 - latched); };
  $('hold').onlostpointercapture = () => setSide(latched);
  $('hold').onpointerup = () => setSide(latched);
  $('hold').onpointercancel = () => setSide(latched);
  $('hold').onkeydown = event => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); setSide(1 - latched); }
  };
  $('hold').onkeyup = event => { if (event.key === ' ' || event.key === 'Enter') setSide(latched); };
  $('hold').onblur = () => setSide(latched);
  $('morph').oninput = () => {
    const value = Number($('morph').value);
    cmd.morph(value / 100);
    $('morph-label').textContent = value === 0 ? releases[0] : value === 100 ? releases[1] : value + '%';
  };
  $('clear').onclick = () => { kind = null; brush = null; refresh(); };
  for (const [id, direction] of [['previous', -1], ['next', 1]]) {
    $(id).onclick = () => {
      const filtered = parts.filter(matches);
      const index = filtered.findIndex(part => part.key === selected);
      choose(filtered[(index + direction + filtered.length) % filtered.length]?.key);
    };
  }
  $('changed').onclick = () => choose(ranked.find(matches)?.key);
  $('png').onclick = () => sky.snapshot().toBlob(blob => { if (blob) save(blob, `sourcefate-${field.id}.png`); });
  $('imagery').onclick = async () => {
    if (overlay) {
      sky.setProjection(null); overlay.remove(); overlay = null;
      $('imagery').setAttribute('aria-pressed', 'false');
      return;
    }
    $('imagery').disabled = true;
    const active = loadNumber;
    try {
      const { imagery } = await import('./sky/aladin.js');
      const instance = await imagery($('aladin'), data.meta.cone, () => {
        if (overlay) sky.setProjection(overlay.project);
      });
      if (active !== loadNumber) { instance.remove(); return; }
      overlay = instance;
      sky.setProjection(overlay.project);
      $('imagery').setAttribute('aria-pressed', 'true');
    } catch (error) {
      $('sky-status').textContent = `Survey imagery unavailable. The catalog overlay is still available. ${error.message}`;
    } finally {
      if (active === loadNumber) $('imagery').disabled = false;
    }
  };

  // AIDEV-TODO Keep this diagnostic behind an explicit URL switch until a hardware gate passes.
  $('gpu').hidden = !navigator.gpu || new URL(location.href).searchParams.get('experimental') !== 'webgpu';
  $('gpu').onclick = async () => {
    $('gpu').disabled = true;
    try {
      const active = await sky.useGPU(message => {
        $('gpu').disabled = false;
        $('gpu').textContent = 'Use WebGPU';
        $('sky-status').textContent = `Restored the previous renderer. ${message}`;
      });
      if (active) $('gpu').textContent = 'WebGPU active';
    } catch (error) {
      $('sky-status').textContent = `WebGPU unavailable. The current renderer is ready. ${error.message}`;
      $('gpu').disabled = false;
    }
  };

  $('clip').hidden = !globalThis.MediaRecorder || !sky.canvas.captureStream;
  $('clip').onclick = async () => {
    if (clipActive || reduced.matches) return;
    clipActive = true;
    $('clip').disabled = true;
    const canvas = sky.snapshot();
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    try {
      const recorder = new MediaRecorder(stream);
      const blobs = [];
      recorder.ondataavailable = event => { if (event.data.size) blobs.push(event.data); };
      recorder.onstop = () => save(new Blob(blobs, { type: recorder.mimeType }), `sourcefate-${field.id}.${recorder.mimeType.includes('mp4') ? 'mp4' : 'webm'}`);
      recorder.start();
      const draw = setInterval(() => ctx.drawImage(sky.snapshot(), 0, 0), 42);
      setSide(1 - latched);
      await new Promise(resolve => setTimeout(resolve, 850));
      setSide(latched);
      await new Promise(resolve => setTimeout(resolve, 850));
      clearInterval(draw);
      recorder.stop();
    } catch {
      $('sky-status').textContent = 'Clip recording unavailable. The PNG download is available.';
    } finally {
      for (const track of stream.getTracks()) track.stop();
      clipActive = false;
      $('clip').disabled = reduced.matches;
    }
  };
  const clipPreference = () => { $('clip').disabled = reduced.matches || clipActive; };
  reduced.addEventListener('change', clipPreference);
  clipPreference();
  document.addEventListener('sourcefate-theme', () => { if (data) refresh({ persist: false }); });

  $('saved').onchange = () => { $('sql').value = savedQueries[$('saved').value]; };
  $('saved').onchange();
  $('sql-form').onsubmit = async event => {
    event.preventDefault();
    const db = database;
    if (!db || !data) return;
    $('run').disabled = true;
    $('sql-status').textContent = 'Running query…';
    $('sql-result').replaceChildren();
    try {
      const response = await db.sql($('sql').value);
      if (db !== database) return;
      const explain = col => {
        const role = /\bb_all\b/i.test($('sql').value) ? 'bAll' : /\blinks\b/i.test($('sql').value) ? 'links'
          : /\bfrom b\b/i.test($('sql').value) ? 'b' : /\bfrom a\b/i.test($('sql').value) ? 'a' : null;
        return columnTooltip(data.meta.columns?.[role]?.[col]);
      };
      table($('sql-result'), response.columns, response.rows, explain);
      $('sql-status').textContent = response.rows.length >= 200 ? 'Showing the first 200 rows.' : `${response.rows.length} ${response.rows.length === 1 ? 'row' : 'rows'}`;
    } catch (error) {
      if (db === database) $('sql-status').textContent = error.message;
    } finally {
      if (db === database) $('run').disabled = false;
    }
  };

  function showLookup(ids) {
    resultRows = lookupRows(ids, byId);
    const found = resultRows.filter(row => row.key).length;
    $('check-status').textContent = `${found} of ${ids.length} IDs found in the loaded pack.` +
      (found < ids.length ? ' Use the local TAP command for IDs outside these results.' : '');
    $('check-query').textContent = found ? displayedQueries(data.meta, 'link closure') : 'No archive query ran in this browser.';
    if (found < ids.length) $('check-query').textContent += '\n\n' + lookupCommand(pair) + bindingOption(pair);
    table($('id-results'), lookupColumns, resultRows, column => {
      if (column === 'older_id') return columnTooltip(data?.meta.columns?.a?.id);
      if (column === 'newer_ids') return columnTooltip(data?.meta.columns?.b?.id);
      const [, key] = column.split(/_(.+)/);
      return columnTooltip(data?.meta.columns?.a?.[key], 'Computed by Sourcefate');
    }, (cell, column, row) => {
      if (column !== 'older_id' || !row.key) return false;
      const button = el('button', row.older_id, cell);
      button.onclick = () => { choose(row.key); $('lineage').scrollIntoView({ block: 'start' }); };
      return true;
    });
    $('exports').hidden = !data || !found;
    $('export-status').textContent = '';
  }

  $('check-form').onsubmit = event => {
    event.preventDefault();
    const text = $('ids').value.trim();
    if (!text) return;
    try {
      const values = [...new Set(text.split(/[\s,]+/).map(sourceId))];
      if (values.length > 200) throw new Error('Enter up to 200 source IDs per check.');
      showLookup(values);
    } catch (error) {
      $('id-results').replaceChildren();
      $('exports').hidden = true;
      if (/^[\w .+*()\-]{1,80}$/.test(text) && /[A-Za-z]/.test(text)) {
        $('check-status').textContent = 'Use the local TAP command to resolve this SIMBAD name, then drop the resulting pack.';
        $('check-query').textContent = `${fieldCommand(pair)} simbad --simbad '${text}' --radius 0.05 --pair ${pair}${bindingOption(pair)}`;
      } else {
        $('check-status').textContent = error.message;
        $('check-query').textContent = lookupCommand(pair) + bindingOption(pair);
      }
    }
  };
  const exportMeta = () => ({ ...data.meta, export: { utc: new Date().toISOString(), olderIds: resultRows.map(row => row.older_id) } });
  $('export-csv').onclick = () => save(archive({ 'ids.csv': csv(lookupColumns, resultRows), 'meta.json': JSON.stringify(exportMeta(), null, 2) }), 'sourcefate-csv.zip');
  $('export-votable').onclick = () => save(new Blob([votable(lookupColumns, resultRows, exportMeta())], { type: 'application/x-votable+xml' }), 'sourcefate.vot');
  $('samp').onclick = async () => {
    $('samp').disabled = true;
    $('export-status').textContent = 'Contacting the local SAMP Web Profile hub…';
    try {
      await sendSamp(votable(lookupColumns, resultRows, exportMeta()));
      $('export-status').textContent = 'The hub notified subscribed clients. Check the desktop application for the table.';
    } catch (error) {
      $('export-status').textContent = `SAMP hand-off unavailable. Download the VOTable to open it in a desktop client. ${error.message}`;
    } finally { $('samp').disabled = false; }
  };

  $('cone-form').onsubmit = event => {
    event.preventDefault();
    const values = new FormData($('cone-form'));
    $('local-command').textContent = `${fieldCommand(pair)} custom --pair ${pair} --cone ${['ra', 'dec', 'radius'].map(key => Number(values.get(key))).join(' ')}${bindingOption(pair)}`;
  };
  const drop = async files => {
    if (!files.length) return;
    $('drop-status').textContent = 'Verifying selected files…';
    try {
      await render({ files });
      $('drop-status').textContent = 'Local pack loaded.';
      $('sky').scrollIntoView({ block: 'start' });
    } catch (error) { $('drop-status').textContent = error.message; }
  };
  $('pack-files').onchange = () => drop($('pack-files').files);
  $('drop').ondragover = event => { event.preventDefault(); $('drop').classList.add('drag'); };
  $('drop').ondragleave = () => $('drop').classList.remove('drag');
  $('drop').ondrop = event => { event.preventDefault(); $('drop').classList.remove('drag'); drop(event.dataTransfer.files); };

  $('share').onclick = async () => {
    const url = await stateURL(stateObject());
    try {
      if (navigator.share) await navigator.share({ title: `Sourcefate · ${field.name}`, url });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        $('share-status').textContent = 'Permalink copied.';
      } else throw new Error('Clipboard unavailable');
    } catch (error) {
      if (error.name === 'AbortError') return;
      $('share-status').replaceChildren();
      const link = el('a', 'Open permalink', $('share-status'));
      link.href = url;
    }
  };

  window.addEventListener('popstate', async () => {
    const next = await readState();
    if (next.field !== field.id || next.pair !== pair) { location.reload(); return; }
    selected = next.source; kind = next.kind; brush = decodedBrush(next.z);
    latched = next.release === '1' ? 1 : 0; setSide(latched);
    refresh({ persist: false });
  });

  await render({ pair, id: field.id }, state).catch(() => {});
  if (data && 'serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then(reg => {
      reg.active?.postMessage({ type: 'cache-tour', pairs: [pair], fields: tours.map(tour => tour.id) });
    }).catch(() => {});
  }
}
