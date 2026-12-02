// AIDEV-NOTE The release package is available as a pinned ES-module CDN build.
const source = 'https://cdn.jsdelivr.net/npm/aladin-lite@3.9.3/+esm';
const hips = 'https://alasky.cds.unistra.fr/DSS/DSSColor';

export async function imagery(element, cone, onResize) {
  const { default: A } = await import(source);
  await A.init;
  const fov = () => cone.radius * 2.27 * Math.max(1, element.clientWidth / Math.max(1, element.clientHeight));
  const instance = A.aladin(element, { target: `${cone.ra} ${cone.dec}`, fov: fov(),
    survey: hips, cooFrame: 'ICRS', projection: 'TAN', showCooGridControl: false, showSimbadPointerControl: false,
    showSettingsControl: false, showZoomControl: false, showFullscreenControl: false, showLayersControl: false,
    showShareControl: false, showStatusBar: false, showCooLocation: false, showReticle: false, showProjectionControl: false, log: false });
  instance.gotoRaDec(cone.ra, cone.dec);
  await new Promise(resolve => requestAnimationFrame(resolve));
  const moc = A.MOCFromCone({ ra: cone.ra, dec: cone.dec, radius: cone.radius }, { color: '#86decc', opacity: .14, fill: false });
  instance.addMOC(moc);
  const observer = new ResizeObserver(() => {
    instance.setFoV(fov());
    requestAnimationFrame(onResize);
  });
  observer.observe(element);
  return { project: (ra, dec) => instance.world2pix(ra, dec), remove: () => {
    observer.disconnect();
    instance.remove();
  } };

}
