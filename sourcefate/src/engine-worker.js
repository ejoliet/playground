import { duckURL, savedQueries } from './engine.js';
import { analyze } from './classify.js';
import { pairs } from './pairs/index.js';
import { csv } from './export.js';

let connection;
let db;

async function initialize() {
  const duck = await import(duckURL);
  const bundle = await duck.selectBundle(duck.getJsDelivrBundles());
  // AIDEV-NOTE Fetch the classic worker with CORS so the service worker can cache its response.
  const script = await fetch(bundle.mainWorker);
  if (!script.ok) throw new Error('DuckDB distribution worker unavailable.');
  const url = URL.createObjectURL(new Blob([await script.text()], { type: 'text/javascript' }));
  try {
    const worker = new Worker(url);
    db = new duck.AsyncDuckDB(new duck.VoidLogger(), worker);
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
    await db.open({ maximumThreads: 1 });
    connection = await db.connect();
    const extensions = new URL('../vendor/duckdb/', import.meta.url).href.replace(/\/$/, '').replaceAll("'", "''");
    await connection.query(`SET custom_extension_repository = '${extensions}'`);
    await connection.query('LOAD parquet');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function rows(sql) {
  const table = await connection.query(sql);
  const fields = table.schema.fields;
  const columns = fields.map(field => field.name);
  return { columns, rows: table.toArray().map(row => Object.fromEntries(fields.map(field => {
    const value = row[field.name];
    return [field.name, field.type.constructor.name === 'Decimal' && value != null ? String(value) : value];
  }))) };
}

const ready = initialize();
ready.catch(() => {});

async function load({ a, b, bAll, links, meta, summary }) {
  if (!pairs[meta.pair]) throw new Error('Unsupported field release pair.');
  await ready;
  for (const [name, buffer] of Object.entries({ a, b, b_all: bAll, links })) {
    await db.registerFileBuffer(name + '.parquet', new Uint8Array(buffer));
    await connection.query(`CREATE TABLE ${name} AS SELECT * FROM read_parquet('${name}.parquet')`);
  }
  const schema = 'id, ra, dec, parallax, parallax_error, pmra, pmra_error, pmdec, pmdec_error, g, color, ruwe, model, demoted';
  const queries = await Promise.all([
    rows('SELECT ' + schema + ' FROM a'),
    rows('SELECT ' + schema + ' FROM b'),
    rows('SELECT ' + schema + ' FROM b_all'),
    rows('SELECT links.* FROM links INNER JOIN a ON a.id = links.a_id INNER JOIN (SELECT id FROM b UNION ALL SELECT id FROM b_all) new_sources ON new_sources.id = links.b_id'),
    rows('SELECT count(*) AS total FROM links'),
  ]);
  if (queries[3].rows.length !== Number(queries[4].rows[0].total)) throw new Error('Pack has missing or duplicate link endpoints.');
  const catalog = Object.fromEntries(['a', 'b', 'bAll', 'links'].map((key, index) => [key, queries[index].rows]));
  const parts = analyze({ ...catalog, meta }, meta.cone, pairs[meta.pair].primary);
  let censusPredicate = meta.linkScope === 'selected' ? 'TRUE' : 'FALSE';
  if (meta.linkScope === 'selected' && meta.cone) {
    const { ra, dec, radius } = meta.cone;
    if (![ra, dec, radius].every(Number.isFinite)) throw new Error('Invalid field cone.');
    censusPredicate = `sin(radians(dec)) * sin(radians(${dec})) +
      cos(radians(dec)) * cos(radians(${dec})) * cos(radians(ra - (${ra}))) >= cos(radians(${radius}))`;
  }
  await connection.query(`CREATE VIEW field_census AS
    SELECT count(*)::BIGINT AS outside_link_scope FROM b_all WHERE ${censusPredicate}`);
  const events = parts.map(part => ({
    component: part.key, event_class: part.kind,
    older_count: part.a.length, newer_count: part.b.filter(row => !row.demoted).length,
    all_source_only: part.b.filter(row => row.demoted).length, trap_count: part.traps.length,
    older_ids: part.a.map(row => row.id).join(' '), newer_ids: part.b.map(row => row.id).join(' '),
    trap_ids: part.traps.join(' '), flags: part.flags.join(' '),
    parallax_z: part.delta?.parallax.z ?? null, pmra_z: part.delta?.pmra.z ?? null, pmdec_z: part.delta?.pmdec.z ?? null,
  }));
  const types = {
    component: 'VARCHAR', event_class: 'VARCHAR', older_count: 'INTEGER', newer_count: 'INTEGER',
    all_source_only: 'INTEGER', trap_count: 'INTEGER', older_ids: 'VARCHAR', newer_ids: 'VARCHAR', trap_ids: 'VARCHAR',
    flags: 'VARCHAR', parallax_z: 'DOUBLE', pmra_z: 'DOUBLE', pmdec_z: 'DOUBLE',
  };
  await connection.query(`CREATE TABLE events (${Object.entries(types).map(pair => pair.join(' ')).join(', ')})`);
  if (events.length) {
    await db.registerFileText('events.csv', csv(Object.keys(types), events));
    await connection.query("COPY events FROM 'events.csv' (FORMAT CSV, HEADER TRUE)");
  }
  const counts = (await rows(savedQueries.counts)).rows[0];
  for (const [key, value] of Object.entries(counts)) {
    if (Number(value ?? 0) !== summary[key]) throw new Error(`Ticker and DuckDB disagree on ${key}.`);
  }
  await connection.query('SET enable_external_access = false');
  await connection.query('SET lock_configuration = true');
  return parts;
}

async function sql(text) {
  const clean = text.trim().replace(/;$/, '');
  if (!/^(SELECT|WITH|DESCRIBE|SHOW|SUMMARIZE)\b/i.test(clean) || clean.includes(';')) {
    throw new Error('Enter a single read-only SELECT, WITH, DESCRIBE, SHOW or SUMMARIZE query.');
  }
  const query = /^(SELECT|WITH)\b/i.test(clean) ? `SELECT * FROM (${clean}) AS user_query LIMIT 200` : clean;
  return rows(query);
}

self.onmessage = async ({ data }) => {
  try {
    const value = data.action === 'load' ? await load(data.payload) : await sql(data.payload);
    self.postMessage({ id: data.id, value });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
