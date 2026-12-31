import { markSelfManaged, type SharedDOMObserver } from './dom-observer.js';
import type { SurfaceHandle } from './types.js';

type View = 'settings' | 'settings-plugins';

export const EXTENSION_STYLES = `
  .ext-body[data-ekd-ext-view] > :is(.ext-scroll,.ext-custom-marketplace-body),
  .ext-body[data-ekd-ext-view] .ext-fixed :is(.ext-toolbar,.ext-subbar,.ext-header__refresh,.ext-custom-marketplace-pending-banner),
  .ext-search__menu:has(> [data-ekd-core-result]) > .ext-search__empty,
  .ext-container--list:has(> [data-ekd-core-row]) > .pp-view > .ext-page-empty {display:none!important}
  [data-ekd-core-result]{display:block;width:100%;border:0;background:none;text-align:left;padding:9px 12px;border-radius:8px;color:var(--color-text);font:inherit;cursor:pointer}
  [data-ekd-core-result]:is(:hover,:focus-visible){background:var(--color-hover)}
  .ekd-ext-heading{display:flex;align-items:center;gap:14px;margin-bottom:18px}
  [data-ekd-ext-panel]{width:100%;max-width:928px;padding:0 24px 48px;box-sizing:border-box;margin:0 auto;flex:none;min-width:0}
  [data-ekd-core-row],.ekd-ext-back{display:flex;align-items:center;border:0;font:inherit;background:transparent;color:var(--color-text);text-align:left;cursor:pointer;gap:12px;border-radius:10px}
  [data-ekd-core-row]{padding:14px 10px;margin:8px -10px 0;flex:none}
  [data-ekd-core-row]:hover,.ekd-ext-back:hover{background:var(--color-hover)}
  [data-ekd-core-row]:focus-visible,.ekd-ext-back:focus-visible{outline:2px solid var(--color-accent);outline-offset:2px}
  [data-ekd-core-row] svg{width:32px;height:32px;flex:none;color:var(--color-text)}
  [data-ekd-core-row] strong{display:block;font:500 14px/20px var(--font-ui,system-ui)}
  [data-ekd-core-row] small,[data-ekd-core-row] .ekd-core-action{font-size:12px;line-height:18px;color:var(--color-text-muted)}
  [data-ekd-core-row] .ekd-core-action{margin-left:auto;white-space:nowrap}
  .ekd-ext-back{padding:6px 8px;margin-left:-8px;font-size:13px;color:var(--color-text-muted)}
`;

export function createExtensionsPage(options: {
  observer: Pick<SharedDOMObserver, 'observe'>;
  mount: (node: HTMLElement, view: View, close: () => void) => SurfaceHandle;
  unmount: (handle: SurfaceHandle) => void;
  status: () => string;
  ensure: () => void;
}) {
  let page: HTMLElement | null = null;
  let tabs: HTMLElement | null = null;
  let tab: HTMLButtonElement | null = null;
  let row: HTMLButtonElement | null = null;
  let result: HTMLButtonElement | null = null;
  let stop: (() => void) | undefined;
  let active: { view: View; body: HTMLElement; panel: HTMLElement; handle: SurfaceHandle; previous: HTMLElement | null; top: number } | null = null;

  function select(button: HTMLElement | null, value: boolean) {
    if (!button) return;
    button.classList.toggle('is-on', value);
    button.setAttribute('aria-selected', String(value));
    button.tabIndex = value ? 0 : -1;
  }
  function onExtensionsLink(event: Event) {
    if ((event.target as Element)?.closest?.('[data-settings-link="extensions"]')) close();
  }
  function close() {
    if (!active) return;
    const { handle, panel, body, previous, top } = active;
    active = null;
    options.unmount(handle);
    panel.remove();
    body.removeAttribute('data-ekd-ext-view');
    select(tab, false);
    if (!tabs?.querySelector('[aria-selected="true"]')) select(previous, true);
    body.scrollTop = top;
  }
  function show(view: View) {
    const body = tabs?.closest<HTMLElement>('.ext-body');
    if (!body || !tab || !tabs || !page || page.style.display === 'none') return false;
    if (active?.view === view) {
      if (view === 'settings-plugins') window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
      return true;
    }
    close();
    const previous = tabs.querySelector<HTMLElement>('[aria-selected="true"]');
    const top = body.scrollTop;
    const panel = markSelfManaged(document.createElement('div'));
    panel.setAttribute('data-ekd-ext-panel', view);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-label', view === 'settings' ? 'KimiCode+' : '增强插件');
    if (view === 'settings') {
      const back = markSelfManaged(document.createElement('button'));
      back.type = 'button';
      back.className = 'ekd-ext-back';
      back.textContent = '‹  返回' + (row?.isConnected ? '已安装插件' : '扩展');
      back.addEventListener('click', () => { close(); (row ?? previous)?.focus?.(); });
      const heading = markSelfManaged(document.createElement('div'));
      heading.className = 'ekd-ext-heading';
      const title = markSelfManaged(document.createElement('strong'));
      title.textContent = 'KimiCode+ 设置';
      heading.append(back, title);
      panel.append(heading);
    }
    const host = markSelfManaged(document.createElement('div'));
    host.setAttribute('data-ekd-ext-host', view);
    panel.append(host);
    body.append(panel);
    try {
      const handle = options.mount(host, view, close);
      active = { view, body, panel, handle, previous, top };
    } catch (error) {
      panel.remove();
      throw error;
    }
    if (view === 'settings-plugins') {
      select(previous, false);
      select(tab, true);
    }
    body.setAttribute('data-ekd-ext-view', view);
    body.scrollTop = 0;
    panel.querySelector('button')?.focus?.();
    return true;
  }
  function nativeClick(event: Event) {
    const target = (event.target as Element)?.closest('[role="tab"]');
    if (target && target !== tab) close();
  }
  function navigate(event: KeyboardEvent) {
    if (!tabs || !tab || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(tabs.querySelectorAll<HTMLButtonElement>('button[role="tab"]'));
    const i = buttons.indexOf(event.target as HTMLButtonElement);
    if (i < 0) return;
    const dest = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (i + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    event.stopImmediatePropagation();
    buttons[dest]?.focus?.();
    buttons[dest]?.click();
  }
  function refreshStatus() {
    const info = row?.querySelector('small');
    if (!info) return;
    const label = options.status();
    if (info.textContent !== label) info.textContent = label;
  }
  function onSearchKey(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.isComposing || !result?.isConnected || !(event.target as Element).matches('.ext-search input')) return;
    if (result.parentElement?.querySelector('.ext-search__suggestion')) return;
    event.preventDefault();
    event.stopPropagation();
    result.click();
  }
  function syncRow() {
    const kind = page?.querySelector('.ext-kind-tabs .ext-kind-tab');
    const list = page?.querySelector('.ext-scroll--list .ext-container--list');
    const input = page?.querySelector<HTMLInputElement>('.ext-search input');
    const query = input?.value.trim().toLowerCase().replace(/\s+/g, '');
    const matches = list && kind?.getAttribute('aria-selected') === 'true'
      && (!query || 'kimicode+核心设置增强插件'.includes(query));
    const menu = matches && query ? page?.querySelector('.ext-search__menu') : null;
    if (result && result.parentElement !== menu) {
      result.remove();
      result = null;
    }
    if (menu && !result) {
      result = markSelfManaged(document.createElement('button'));
      result.type = 'button';
      result.setAttribute('role', 'option');
      result.setAttribute('data-ekd-core-result', '');
      result.textContent = 'KimiCode+ · 核心设置与更新';
      result.addEventListener('mousedown', event => event.preventDefault());
      result.addEventListener('click', () => { input?.blur?.(); show('settings'); });
      menu.append(result);
    }
    if (!list || !matches) {
      row?.remove();
      row = null;
      return;
    }
    if (!row) {
      row = markSelfManaged(document.createElement('button'));
      row.type = 'button';
      row.setAttribute('data-ekd-core-row', '');
      row.innerHTML = '<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="9" fill="currentColor" opacity=".07"/><path d="M9 9v14m0-6 8-8m-5 5 6 9m4-14v7m-3.5-3.5h7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span><strong>KimiCode+</strong><small></small></span><span class="ekd-core-action">设置 ›</span>';
      row.addEventListener('click', () => show('settings'));
    }
    refreshStatus();
    if (row.parentElement !== list) list.insertBefore(row, list.firstElementChild);
  }
  function detach() {
    close();
    tabs?.removeEventListener('click', nativeClick, true);
    tabs?.removeEventListener('keydown', navigate, true);
    tab?.remove();
    tab = null;
    tabs = null;
    result?.remove();
    result = null;
    row?.remove();
    row = null;
  }
  function dispose() {
    detach();
    stop?.();
    stop = undefined;
    page?.removeEventListener('input', syncRow);
    page?.removeEventListener('keydown', onSearchKey, true);
    page = null;
  }
  function sync() {
    const next = document.querySelector<HTMLElement>('.ext-page');
    if (next !== page) {
      dispose();
      page = next;
      if (page) {
        page.addEventListener('input', syncRow);
        page.addEventListener('keydown', onSearchKey, true);
        stop = options.observer.observe({ target: page, attributes: true, attributeFilter: ['style'] }, options.ensure);
      }
    }
    if (!page || page.style.display === 'none') {
      if (tabs || row || result) detach();
      return;
    }
    const target = page.querySelector<HTMLElement>('.ext-body .ext-header .ui-page-tabs');
    if (target !== tabs || (tab && !tab.isConnected)) detach();
    if (!target) return;
    if (!tab) {
      const template = target.querySelector('button[role="tab"]');
      if (!template) return;
      tabs = target;
      tab = markSelfManaged(template.cloneNode(false) as HTMLButtonElement);
      tab.setAttribute('data-ekd-ext-tab', 'plugins-ekd');
      tab.textContent = '增强插件';
      select(tab, false);
      tab.addEventListener('click', () => show('settings-plugins'));
      tabs.addEventListener('click', nativeClick, true);
      tabs.addEventListener('keydown', navigate, true);
      tabs.append(tab);
    }
    if (active && (!active.panel.isConnected || (active.view === 'settings-plugins' && tabs?.querySelector('[aria-selected="true"]') !== tab))) close();
    syncRow();
  }
  function settingsLink(dialog: Element) {
    return dialog.querySelector<HTMLButtonElement>('button[data-settings-link="extensions"], [data-settings-link="extensions"] button');
  }
  function supported(dialog?: Element) {
    const root = document.querySelector<HTMLElement>('.ext-page');
    return Boolean(root && (dialog ? settingsLink(dialog) : root.style.display !== 'none' || document.querySelector('button.extensions-entry'))
      && root.querySelector('.ext-body .ext-header .ui-page-tabs button[role="tab"], .ext-body--details .plugin-details__back'));
  }
  async function open(view: View, current: () => boolean, link?: HTMLButtonElement | null) {
    if (link) {
      close();
      link.click();
    } else if (document.querySelector<HTMLElement>('.ext-page')?.style.display === 'none') {
      const entry = document.querySelector<HTMLButtonElement>('button.extensions-entry');
      if (!entry) throw new Error('请先从侧边栏打开「扩展」');
      entry.click();
    }
    await Promise.resolve();
    if (!current()) return false;
    document.querySelector<HTMLButtonElement>('.ext-page .ext-body--details .plugin-details__back')?.click();
    const deadline = Date.now() + 2500;
    while (current()) {
      sync();
      if (!link?.isConnected && show(view)) return true;
      if (Date.now() >= deadline) throw new Error('扩展页面暂不可用，请重新打开「扩展」');
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return false;
  }
  return { sync, dispose, open, supported, settingsLink, refreshStatus, onExtensionsLink };
}
