import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { analyze, classes, flagNames, summarize } from '../src/classify.js';
import { changes, mostChanged } from '../src/delta.js';
import { sourceId } from '../src/graph.js';
import { readState, stateURL } from '../src/state.js';
import { csv, votable, archive } from '../src/export.js';
import { pairs } from '../src/pairs/index.js';
import { fixture, id, cone } from './fixtures.js';

test('all event classes and flags, cross-boundary centroid, and same-ID trap', () => {
  const parts = analyze(fixture, cone, 'verified-probable');
  assert.deepEqual(new Set(parts.map(part => part.kind)), new Set(classes));
  assert.deepEqual(new Set(parts.flatMap(part => part.flags)), new Set(flagNames));
  const trap = parts.find(part => part.key === 'a' + id(2));
  assert.deepEqual(trap.traps, [id(2)]);
  assert.deepEqual(trap.delta.parallax, { delta: 10, error: 5, z: 2 });
  assert.equal(parts.find(part => part.key === 'b' + id(2)).kind, 'appeared');
  assert.ok(parts.some(part => part.key === 'a' + id(9)));
  assert.ok(!parts.some(part => part.key === 'a' + id(10)));
  assert.deepEqual(summarize(parts), { a: 9, b: 9, bAll: 1, id_trap: 1, kept: 1, renumbered: 2,
    split: 1, merged: 1, ambiguous: 1, vanished: 1, appeared: 2 });
  assert.ok(!mostChanged(parts).includes(trap));
});

test('nearest links, tied presumed primaries, and verified probable flags', () => {
  const a = [{ id: id(1) }];
  const b = [{ id: id(1) }, { id: id(2) }];
  const links = [
    { a_id: id(1), b_id: id(1), angular_distance: 1, probable: false },
    { a_id: id(1), b_id: id(2), angular_distance: 2, probable: true },
  ];
  assert.equal(analyze({ a, b, links }, null, 'nearest')[0].flags.includes('id_trap'), false);
  assert.equal(analyze({ a, b, links }, null, 'verified-probable')[0].flags.includes('id_trap'), true);
  links[0].angular_distance = 2;
  assert.equal(analyze({ a, b, links }, null, 'nearest')[0].flags.includes('id_trap'), false);
  links[0].probable = true;
  links[0].angular_distance = 4;
  assert.equal(analyze({ a, b, links }, null, 'verified-probable')[0].flags.includes('id_trap'), false);
});

test('missing endpoint or numeric IDs fail closed', () => {
  assert.throws(() => sourceId(Number(id(2))), /BigInt/);
  assert.throws(() => analyze({ ...fixture, b: [] }, cone, 'nearest'), /missing endpoint/);
  assert.equal(sourceId(BigInt(id(5))), id(5));
  assert.throws(() => sourceId('9223372036854775808'), /Invalid/);
});

test('deltas preserve missing values and zero uncertainty', () => {
  const delta = changes({ a: [{ parallax: null, pmra: 1, pmra_error: 0, pmdec_error: -1 }], b: [{ pmra: 2, pmra_error: 0, pmdec_error: 4 }], links: [{}] });
  assert.deepEqual(delta.parallax, { delta: null, error: null, z: null });
  assert.deepEqual(delta.pmra, { delta: 1, error: 0, z: null });
  assert.equal(delta.pmdec.error, null);
});

test('permalink and exports preserve IDs above Number.MAX_SAFE_INTEGER', async () => {
  const state = { pair: 'dr2-dr3', field: 'ngp', source: 'a' + id(7), z: 'pmra,2,Infinity' };
  const base = 'https://example.org/playground/sourcefate/';
  assert.deepEqual(await readState(await stateURL(state, base)), state);
  assert.deepEqual(await readState(await stateURL(state, base, false)), state);
  const columns = ['older_id', 'newer_ids'];
  const rows = [{ older_id: id(7), newer_ids: id(8) }];
  assert.match(csv(columns, rows), new RegExp(id(7)));
  const meta = { endpoint: 'https://tap.example/?a=1&b=2' };
  assert.match(votable(columns, rows, meta), /samp|meta\.json/);
  assert.match(votable(columns, rows, meta), new RegExp(id(8)));
  const zip = await archive({ 'ids.csv': csv(columns, rows), 'meta.json': JSON.stringify(meta) }).arrayBuffer();
  assert.equal(new DataView(zip).getUint32(0, true), 0x04034b50);
});

test('Python package and JS pair definitions agree', async () => {
  for (const [id, js] of Object.entries(pairs)) {
    const raw = await readFile(new URL(`../pairs/${id}.json`, import.meta.url), 'utf8');
    const python = await readFile(new URL(`../sourcefate_fetch/${id}.json`, import.meta.url), 'utf8');
    assert.equal(raw, python);
    const { releases, epochs, primary } = JSON.parse(raw);
    assert.deepEqual({ releases, epochs, primary }, js);
  }
});

test('selected-catalog scope keeps all-source-only rows out of DR4 identity events', () => {
  const a = [{ id: id(1) }, { id: id(2) }, { id: id(3) }];
  const b = [{ id: id(10) }, { id: id(2) }, { id: id(3) }];
  const bAll = [{ id: id(1), demoted: true }, { id: id(11), demoted: true }];
  const links = [
    { a_id: id(1), b_id: id(10), probable: true },
    { a_id: id(2), b_id: id(2), probable: false },
  ];
  const data = { a, b, bAll, links, meta: { linkScope: 'selected' } };
  const parts = analyze(data, null, 'verified-probable');
  assert.equal(summarize(parts).appeared, 1);
  assert.equal(summarize(parts).bAll, 0);
  assert.ok(parts.every(part => part.traps.length === 0));
  assert.throws(() => analyze({ ...data, links: [...links, { a_id: id(2), b_id: id(11) }] }, null, 'verified-probable'),
    /missing endpoint/);
});
