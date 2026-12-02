export const savedQueries = {
  counts: `SELECT
  CAST(coalesce(sum(older_count), 0) AS BIGINT) AS a,
  CAST(coalesce(sum(newer_count), 0) AS BIGINT) AS b,
  CAST(coalesce(sum(all_source_only), 0) AS BIGINT) + (SELECT outside_link_scope FROM field_census) AS "bAll",
  CAST(coalesce(sum(trap_count), 0) AS BIGINT) AS id_trap,
  CAST(coalesce(count_if(event_class = 'kept'), 0) AS BIGINT) AS kept,
  CAST(coalesce(count_if(event_class = 'renumbered'), 0) AS BIGINT) AS renumbered,
  CAST(coalesce(count_if(event_class = 'split'), 0) AS BIGINT) AS split,
  CAST(coalesce(count_if(event_class = 'merged'), 0) AS BIGINT) AS merged,
  CAST(coalesce(count_if(event_class = 'ambiguous'), 0) AS BIGINT) AS ambiguous,
  CAST(coalesce(count_if(event_class = 'vanished'), 0) AS BIGINT) AS vanished,
  CAST(coalesce(count_if(event_class = 'appeared'), 0) AS BIGINT) AS appeared
FROM events`,
  events: 'SELECT event_class, count(*) AS components FROM events GROUP BY 1 ORDER BY 2 DESC, 1',
  traps: 'SELECT component, older_ids, newer_ids, trap_ids FROM events WHERE trap_count > 0',
  links: 'SELECT * FROM links LIMIT 100',
};
export const duckURL = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.29.0/+esm';

export function startEngine() {
  const worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
  const pending = new Map();
  let next = 0;
  worker.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data.value);
  };
  const close = (reason = 'Field database closed.') => {
    worker.terminate();
    for (const request of pending.values()) request.reject(new Error(reason));
    pending.clear();
  };
  worker.onerror = event => close(event.message || 'DuckDB worker failed to start.');
  const call = (action, payload, transfer = []) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, action, payload }, transfer);
  });
  return { load: data => call('load', data, [data.a, data.b, data.bAll, data.links]),
    sql: query => call('sql', query), close };
}
