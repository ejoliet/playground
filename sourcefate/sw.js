const cacheName = 'sourcefate-v11';
const shell = ['./', './index.html', './styles.css', './favicon.svg', './fields/releases.json', './fields/tours.json',
  ...['ticker', 'state', 'app', 'field', 'engine', 'engine-worker', 'classify', 'delta', 'graph', 'palette', 'charts', 'export',
    'tooltips', 'pull-renderer', 'pairs/index', 'sky/blink', 'sky/webgl', 'sky/webgpu', 'sky/aladin'].map(name => './src/' + name + '.js')];

self.addEventListener('install', event => event.waitUntil(
  caches.open(cacheName).then(cache => cache.addAll(shell)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('sourcefate-') && key !== cacheName).map(key => caches.delete(key))))
    .then(() => self.clients.claim())
));

self.addEventListener('message', event => {
  if (event.data?.type !== 'cache-tour') return;
  const { pairs, fields } = event.data;
  const names = ['a.parquet', 'b.parquet', 'b_all.parquet', 'links.parquet', 'summary.json', 'meta.json'];
  const urls = pairs.flatMap(pair => fields.flatMap(field => names.map(name => `./fields/${pair}/${field}/${name}`)));
  event.waitUntil(caches.open(cacheName).then(cache => Promise.allSettled(urls.map(async url => {
    if (!await cache.match(url)) await cache.add(url);
  }))));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (!(url.href.startsWith(self.registration.scope) || url.hostname === 'cdn.jsdelivr.net')) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (request.mode === 'navigate') {
      try { return await fetch(request); } catch { return cache.match('./index.html'); }
    }
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone()).catch(() => {});
    return response;
  })());
});
