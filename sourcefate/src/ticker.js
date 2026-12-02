import { readState } from './state.js';
import { pairs } from './pairs/index.js';

export const $ = id => document.getElementById(id);
export const formatCount = value => new Intl.NumberFormat('en').format(value);
export const fieldRoot = (pair, field) => new URL(`../fields/${pair}/${field}/`, import.meta.url);
export const readJSON = async url => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`File unavailable (${response.status}).`);
  return response.json();
};

export function releaseStatus(pair, available, local = false) {
  if (local) return 'Comparison from a local field pack.';
  if (pair === 'dr3-dr4') return 'ESA’s neighbourhood links cover the selected catalogs. The all-source-only count is a separate cone census.';
  return available.includes('dr3-dr4') ? 'Earlier Gaia release comparison.' : 'Gaia DR2 → DR3 tour. Released DR4 field packs are awaiting verification.';
}

export function showTicker(summary, field, pair) {
  const [older, newer] = pairs[pair].releases;
  $('field-heading').textContent = field.name;
  $('field-target').textContent = field.target ?? 'Gaia field atlas';
  $('coordinates').textContent = field.radius ? `ICRS ${field.ra.toFixed(4)}°, ${field.dec.toFixed(4)}° · r = ${field.radius.toFixed(3)}°` : '';
  $('release-label').textContent = `Gaia ${older} → ${newer} · Release comparison`;
  $('ticker').textContent = summary ? `${field.name} has ${formatCount(summary.a)} ${older} and ${formatCount(summary.b)} ${newer} sources${summary.bAll ? ` (+${formatCount(summary.bAll)} all-source only)` : ''}. ${summary.a ? (100 * summary.kept / summary.a).toFixed(1) + '% kept their ID' : 'There are no older sources'}, with ${formatCount(summary.renumbered)} renumbered, ${formatCount(summary.split)} split, ${formatCount(summary.merged)} merged and ${formatCount(summary.id_trap)} ID traps.` : 'Summary unavailable for this field.';
  $('metrics').hidden = !summary;
  $('metrics').replaceChildren();
  if (!summary) return;
  for (const [value, label] of [[summary.a, older + ' sources'], [summary.b, newer + ' sources'], [summary.kept, 'IDs kept'], [summary.id_trap, 'ID traps']]) {
    const cell = document.createElement('div');
    cell.className = 'metric';
    const strong = document.createElement('strong');
    const small = document.createElement('small');
    strong.textContent = formatCount(value);
    small.textContent = label;
    cell.append(strong, small);
    $('metrics').append(cell);
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? '☼' : '☾';
  $('theme').setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
}

async function start() {
  try { setTheme(localStorage.getItem('sourcefate-theme') === 'light' ? 'light' : 'dark'); } catch { setTheme('dark'); }
  $('theme').onclick = () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(theme);
    try { localStorage.setItem('sourcefate-theme', theme); } catch {}
    document.dispatchEvent(new Event('sourcefate-theme'));
  };
  // The CSS scroll timeline drives continuous progress. Older browsers advance by section.
  if (!CSS.supports('animation-timeline: scroll()') && 'IntersectionObserver' in window) {
    const chapters = [...document.querySelectorAll('main section')];
    const observer = new IntersectionObserver(entries => {
      const current = entries.find(entry => entry.isIntersecting);
      if (current) {
        const step = (chapters.indexOf(current.target) + 1) / chapters.length;
        $('reading-progress').style.setProperty('--progress', step);
      }
    }, { rootMargin: '-10% 0px -70% 0px' });
    chapters.forEach(chapter => observer.observe(chapter));
  }
  const [state, tours, releases] = await Promise.all([readState(), readJSON(new URL('../fields/tours.json', import.meta.url)),
    readJSON(new URL('../fields/releases.json', import.meta.url))]);
  const pair = releases.available.includes(state.pair) ? state.pair : releases.default;
  const field = tours.find(tour => tour.id === state.field) ?? tours[0];
  $('release-status').textContent = releaseStatus(pair, releases.available);
  const releasePairs = [...new Set(releases.available)];
  if (releasePairs.length > 1) {
    const menu = document.createElement('select');
    menu.setAttribute('aria-label', 'Release pair');
    for (const id of releasePairs) menu.add(new Option(pairs[id].releases.join(' → '), id));
    menu.value = pair;
    menu.onchange = () => { location.search = new URLSearchParams({ field: field.id, pair: menu.value }).toString(); };
    $('field-tabs').before(menu);
  }
  for (const tour of tours) {
    const tab = document.createElement('button');
    tab.textContent = tour.short;
    tab.dataset.field = tour.id;
    tab.setAttribute('aria-pressed', String(tour.id === field.id));
    tab.onclick = () => { location.href = `?field=${tour.id}&pair=${pair}`; };
    $('field-tabs').append(tab);
  }
  const summary = await readJSON(new URL('summary.json', fieldRoot(pair, field.id))).catch(() => null);
  showTicker(summary, field, pair);
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const { startApp } = await import('./app.js');
  await startApp({ state, field, pair, summary, tours, available: releasePairs });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
start().catch(error => { $('load-status').textContent = error.message; });
