export function tooltip(element, text) {
  if (!text) return;
  element.dataset.tooltip = text;
  element.title = text;
  element.tabIndex = 0;
  element.setAttribute('aria-label', element.textContent + '. ' + text.replaceAll('\n', '. '));
}

export function installTooltips() {
  const tip = document.createElement('div');
  const native = typeof tip.showPopover === 'function';
  tip.className = 'field-tooltip';
  tip.id = 'column-tooltip';
  tip.setAttribute('role', 'tooltip');
  if (native) tip.setAttribute('popover', 'manual');
  tip.hidden = true;
  document.body.append(tip);
  let active;
  function close() {
    if (!active) return;
    if (native && tip.matches(':popover-open')) tip.hidePopover();
    active.style.removeProperty('anchor-name');
    active.removeAttribute('aria-describedby');
    tip.hidden = true;
    active = null;
  }
  function open(element) {
    if (element === active) return;
    close();
    active = element;
    tip.textContent = element.dataset.tooltip;
    active.setAttribute('aria-describedby', tip.id);
    tip.hidden = false;
    if (native) tip.showPopover();
    const anchor = native && CSS.supports('position-anchor', '--gaia-column')
      && CSS.supports('position-area', 'block-start span-inline-end') && element.getBoundingClientRect().y > 140;
    tip.classList.toggle('anchored', anchor);
    if (anchor) {
      element.style.setProperty('anchor-name', '--gaia-column');
      return;
    }
    const rect = element.getBoundingClientRect();
    const x = Math.max(10, Math.min(rect.left, innerWidth - tip.offsetWidth - 10));
    const y = rect.top > tip.offsetHeight + 14 ? rect.top - tip.offsetHeight - 7 : rect.bottom + 7;
    tip.style.left = x + 'px';
    tip.style.top = Math.max(10, Math.min(y, innerHeight - tip.offsetHeight - 10)) + 'px';
  }
  document.addEventListener('pointerover', event => {
    const element = event.target.closest?.('[data-tooltip]');
    if (element && event.pointerType !== 'touch') open(element);
  });
  document.addEventListener('pointerout', event => {
    if (active?.contains(event.target) && !active.contains(event.relatedTarget) && active !== document.activeElement) close();
  });
  document.addEventListener('focusin', event => {
    const element = event.target.closest?.('[data-tooltip]');
    if (element) open(element);
    else close();
  });
  document.addEventListener('click', event => {
    const element = event.target.closest?.('[data-tooltip]');
    if (element) open(element);
    else close();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  document.addEventListener('scroll', close, { capture: true, passive: true });
}
