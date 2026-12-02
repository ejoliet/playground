export async function readState(url = location.href) {
  const { searchParams, hash } = new URL(url);
  if (!hash.startsWith('#s=') || !globalThis.DecompressionStream) return Object.fromEntries(searchParams);
  try {
    const base64 = hash.slice(3).replaceAll('-', '+').replaceAll('_', '/');
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  } catch {
    return Object.fromEntries(searchParams);
  }
}

export async function stateURL(state, base = location.href, compress = true) {
  const url = new URL(base);
  url.search = new URLSearchParams(state).toString();
  url.hash = '';
  if (compress && globalThis.CompressionStream) {
    const stream = new Blob([JSON.stringify(state)]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    url.hash = 's=' + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }
  return url.href;
}
