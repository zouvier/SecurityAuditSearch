import {
  byProtocol,
  csv,
  filterReports,
  health,
  indexText,
  normalize,
  prefs,
  sortReports,
  unique,
  verifyLinks,
} from './model.js';
import { html, button, empty } from './ui.js';
import { header, footer, results, intro, clearSearch, nav, pageSize } from './explorer.js';
import { sourcesView } from './sources.js';
import { detail, compare, filterDialog, exportDialog, manage, help } from './dialogs.js';

const $ = (selector) => document.querySelector(selector);
const main = $('#main'),
  dialog = $('#dialog'),
  toast = $('#toast');
const key = 'audit-atlas.preferences.v1';
const narrowSearch = matchMedia('(max-width: 1080px)');
let timeout;
function status(text) {
  clearTimeout(timeout);
  toast.textContent = text;
  toast.classList.add('visible');
  timeout = setTimeout(() => toast.classList.remove('visible'), 3200);
}
function readPrefs(reports) {
  try {
    const value = localStorage.getItem(key);
    return { local: true, prefs: prefs(JSON.parse(value), reports) };
  } catch {
    return { local: false, prefs: prefs(null, reports) };
  }
}
function init(data) {
  const list = data.reports;
  const allGroups = byProtocol(list);
  const facets = {
    firm: unique(list.map((r) => r.firm)),
    network: unique(list.flatMap((r) => r.networks)),
    year: unique(list.map((r) => r.date.slice(0, 4))).reverse(),
    protocol: unique(list.map((r) => r.protocol)),
    kind: unique(list.map((r) => r.kind)),
  };
  const checked = data.sources
    .map((s) => s.success)
    .filter(Boolean)
    .sort()[0];
  const old = !checked || Date.now() - Date.parse(checked) > 7 * 86400000;
  const c = {
    data,
    allGroups,
    facets,
    checked,
    old,
    compact: narrowSearch.matches,
    ...readPrefs(list),
    issues: old || data.sources.some((s) => s.error) || list.some((r) => health(r) !== 'Checked'),
    byId: new Map(list.map((r) => [r.id, r])),
    sources: new Map(data.sources.map((s) => [s.id, s])),
    index: new Map(list.map((r) => [r.id, indexText(r)])),
  };
  let modal = '',
    record = '',
    returnTarget = null;

  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(c.prefs));
      c.local = true;
    } catch {
      c.local = false;
    }
    renderHeader();
  }
  function renderHeader() {
    document.documentElement.dataset.theme = c.prefs.theme;
    c.changes = data.events.filter(
      (e) => e.record && c.prefs.watch.includes(c.byId.get(e.record)?.protocol)
    );
    c.unread = c.changes.some((e) => e.at > c.prefs.seen);
    $('#header').innerHTML = header(c);
  }
  function setFilters() {
    const allFilters = Object.entries(c.filters).filter(([, v]) => v);
    const params = new URLSearchParams();
    if (c.protocol) params.set('name', c.protocol);
    if (modal === 'detail' && record) params.set('report', record);
    if (c.view !== 'reports') params.set('view', c.view);
    if (c.num > 1) params.set('page', String(c.num));
    if (c.sort !== 'date' || c.dir !== 'desc') params.set('order', c.sort + '-' + c.dir);
    for (const [k, v] of allFilters) params.set(k, v);
    const hash = '#' + c.page + (params.size ? '?' + params : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function route(initial = false) {
    toast.classList.remove('visible');
    if (dialog.open) closeModal(false);
    let [page, query] = location.hash.slice(1).split('?');
    const params = new URLSearchParams(query);
    const protocol =
      page === 'protocol' && facets.protocol.includes(params.get('name')) ? params.get('name') : '';
    if (!protocol && !nav.some(([v]) => v === page)) page = 'explore';
    const filters = { q: (params.get('q') || '').slice(0, 160) };
    for (const field of ['firm', 'network', 'kind', 'protocol']) {
      if (field === 'protocol' && protocol) continue;
      if (facets[field].includes(params.get(field))) filters[field] = params.get(field);
    }
    if (c.sources.has(params.get('source'))) filters.source = params.get('source');
    for (const k of ['from', 'to']) if (/^\d{4}-\d\d-\d\d$/.test(params.get(k))) filters[k] = params.get(k);
    for (const k of ['code', 'attention']) if (params.get(k) === 'true') filters[k] = true;
    if (protocol && /^[a-f0-9]{7,40}$/.test(params.get('ref'))) filters.ref = params.get('ref');
    const view =
      page === 'explore' && params.get('view') === 'protocols'
        ? 'protocols'
        : page === 'watchlist' && params.get('view') === 'changes'
          ? 'changes'
          : 'reports';
    const order = /^(date|protocol|firm|network)-(asc|desc)$/.exec(params.get('order'));
    Object.assign(c, {
      page,
      protocol,
      filters,
      view,
      pool: list,
      num: Math.max(1, Number.parseInt(params.get('page')) || 1),
      sort: order?.[1] || 'date',
      dir: order?.[2] || 'desc',
      comparing: false,
      selection: [],
    });
    render();
    window.scrollTo(0, 0);
    if (!initial) main.focus({ preventScroll: true });
    const target = params.get('report');
    if (target && c.byId.has(target)) openModal('detail', target);
    else if (target) status('That report is unavailable in this snapshot.');
  }
  function compute() {
    c.pool =
      c.page === 'saved'
        ? list.filter((r) => c.prefs.saved.includes(r.id))
        : c.page === 'watchlist'
          ? list.filter((r) => c.prefs.watch.includes(r.protocol))
          : c.protocol
            ? list.filter((r) => r.protocol === c.protocol)
            : list;
    const filtered = filterReports(c.pool, c.filters, c.index);
    c.rows = sortReports(filtered, c.sort, c.dir, c.page === 'saved' ? c.prefs.pinned : []);
    c.groups = byProtocol(c.rows);
    const count =
      c.view === 'changes' ? c.changes.length : c.view === 'protocols' ? c.groups.length : c.rows.length;
    c.num = Math.min(c.num, Math.max(1, Math.ceil(count / pageSize)));
    return count;
  }
  function paintResults() {
    if (c.page === 'sources') return;
    const count = compute();
    $('#results').innerHTML = results(c);
    $('#matches').textContent = count + ' ' + c.view;
    if ($('#search-extra')) $('#search-extra').innerHTML = clearSearch(c.filters.q);
    setFilters();
  }
  function render() {
    renderHeader();
    document.title = (c.protocol || nav.find(([t]) => t === c.page)?.[1] || 'Explorer') + ' · Audit Atlas';
    if (c.page === 'sources') {
      main.innerHTML = sourcesView(c);
    } else {
      main.innerHTML = html`${intro(c)}<div class="sr-only" id="matches" role="status"></div>
        <section class="frame" id="results" tabindex="-1" aria-label="Results"></section>`;
      paintResults();
    }
  }
  function renderDialog() {
    const views = {
      detail: () => detail(c, c.byId.get(record)),
      compare: () => compare(c),
      filters: () => filterDialog(c),
      export: () => exportDialog(c),
      manage: () => manage(c),
      help: () => help(c),
    };
    dialog.className = 'modal ' + modal;
    dialog.innerHTML = views[modal]();
    dialog.append(toast);
  }
  function openModal(which, id = '') {
    toast.classList.remove('visible');
    if (!dialog.open) returnTarget = document.activeElement;
    modal = which;
    record = id;
    renderDialog();
    setFilters();
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add('modal-open');
    dialog.scrollTop = 0;
    $('#dialog-title').focus({ preventScroll: true });
  }
  function closeModal(sync = true) {
    if (dialog.open) dialog.close();
    document.body.append(toast);
    document.documentElement.classList.remove('modal-open');
    modal = '';
    record = '';
    if (sync) setFilters();
    const dest = returnTarget;
    returnTarget = null;
    if (dest?.isConnected) dest.focus({ preventScroll: true });
    else if (dest?.dataset?.act) restore(dest.dataset.act, dest.dataset.id);
  }
  function restore(action, id = '') {
    const target = [...document.querySelectorAll('[data-act]')].find(
      (el) =>
        el.dataset.act === action &&
        (el.dataset.id || '') === id &&
        el.closest('dialog') === (dialog.open ? dialog : null)
    );
    (target || (dialog.open ? $('#dialog-title') : $('#results')))?.focus({ preventScroll: true });
  }
  function updatePreferences(action, id) {
    const field = action === 'save' ? 'saved' : action === 'pin' ? 'pinned' : 'watch';
    const value = c.prefs[field];
    if (field === 'watch' ? !facets.protocol.includes(id) : !c.byId.has(id)) return;
    const active = !value.includes(id);
    c.prefs[field] = active ? [id, ...value] : value.filter((v) => v !== id);
    if (field === 'saved' && !active) c.prefs.pinned = c.prefs.pinned.filter((v) => v !== id);
    if (field === 'watch' && !active && c.filters.protocol === id && c.page === 'watchlist')
      delete c.filters.protocol;
    if (c.page === 'saved' || c.page === 'watchlist') {
      c.selection = c.selection.filter((x) =>
        c.page === 'saved' ? c.prefs.saved.includes(x) : c.prefs.watch.includes(c.byId.get(x).protocol)
      );
      if (c.selection.length < 2 && modal === 'compare') closeModal();
    }
    persist();
    render();
    if (dialog.open) {
      const scroll = dialog.scrollTop;
      const pick = $('#picker')?.value;
      renderDialog();
      if (pick) {
        $('#picker').value = pick;
        filterPicker(pick);
      }
      dialog.scrollTop = scroll;
    }
    restore(action, id);
    status(
      action === 'watch'
        ? active
          ? 'Watching ' + id
          : 'Stopped watching ' + id
        : action === 'pin'
          ? active
            ? 'Report pinned'
            : 'Report unpinned'
          : active
            ? 'Report saved'
            : 'Removed from saved'
    );
  }
  function filterPicker(value) {
    const items = [...dialog.querySelectorAll('[data-option]')];
    for (const item of items) item.hidden = !normalize(item.dataset.option).includes(normalize(value));
    $('.no-protocol').hidden = items.some((x) => !x.hidden);
  }
  function resetComparison() {
    c.comparing = false;
    c.selection = [];
  }
  function choose(id) {
    if (c.selection.includes(id)) c.selection = c.selection.filter((v) => v !== id);
    else if (c.selection.length === 2) status('Deselect a report before choosing another.');
    else if (c.byId.has(id)) c.selection.push(id);
    paintResults();
    const box = main.querySelector('input[data-id="' + CSS.escape(id) + '"]');
    box?.focus({ preventScroll: true });
  }
  async function copy(value, message) {
    try {
      await navigator.clipboard.writeText(value);
      status(message);
    } catch {
      const text = document.createElement('textarea');
      text.value = value;
      text.readOnly = true;
      text.className = 'copy-fallback';
      const parent = dialog.open ? dialog : main;
      parent.append(text);
      text.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        /* Manual selection remains. */
      }
      if (ok) text.remove();
      status(ok ? message : 'Select and copy the highlighted text.');
    }
  }
  function download(format) {
    const json = format === 'json';
    const blob = new Blob([json ? JSON.stringify(c.rows, null, 2) : '\ufeff' + csv(c.rows)], {
      type: json ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'audit-atlas-' + (c.checked?.slice(0, 10) || 'reports') + (json ? '.json' : '.csv');
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    closeModal();
    status('Exported ' + c.rows.length + ' reports');
  }
  function act(action, id) {
    switch (action) {
      case 'close':
        closeModal();
        break;
      case 'help':
      case 'manage':
      case 'export':
      case 'filters':
      case 'detail':
        openModal(action, id);
        break;
      case 'theme':
        c.prefs.theme = c.prefs.theme === 'dark' ? 'light' : 'dark';
        persist();
        restore('theme');
        break;
      case 'download':
        download(id);
        break;
      case 'save':
      case 'pin':
      case 'watch':
        updatePreferences(action, id);
        break;
      case 'permalink':
        copy(
          location.origin + location.pathname + '#explore?report=' + encodeURIComponent(id),
          'Record link copied'
        );
        break;
      case 'copy':
        copy(id, 'Code reference copied');
        break;
      case 'example':
        closeModal();
        location.hash = '#explore?q=Uniswap+margin';
        break;
      case 'view':
        c.view = id;
        c.num = 1;
        resetComparison();
        if (c.page === 'watchlist') c.filters = { q: '' };
        render();
        restore(action, id);
        break;
      case 'clear-search':
        $('#query').value = '';
        c.num = 1;
        c.filters.q = '';
        paintResults();
        $('#query').focus();
        break;
      case 'reset':
        c.filters = { q: '' };
        c.num = 1;
        render();
        $('#query')?.focus();
        break;
      case 'reference':
        c.filters.ref = c.filters.ref === id ? '' : id;
        c.num = 1;
        paintResults();
        main.querySelector('.trail').open = true;
        restore(action, id);
        break;
      case 'reset-one':
        delete c.filters[id];
        c.num = 1;
        render();
        $('#query')?.focus();
        break;
      case 'follow-filter':
        c.view = 'reports';
        c.num = 1;
        c.filters.protocol = c.filters.protocol === id ? '' : id;
        render();
        restore(action, id);
        break;
      case 'clear-filters':
        // Reset native date editors as well as their values. WebKit can retain a
        // partially cleared day in the shadow editor when just assigning value.
        dialog.innerHTML = filterDialog({ ...c, filters: {} });
        dialog.append(toast);
        restore('clear-filters');
        break;
      case 'sort':
        c.dir = c.sort === id ? (c.dir === 'asc' ? 'desc' : 'asc') : id === 'date' ? 'desc' : 'asc';
        c.sort = id;
        c.num = 1;
        paintResults();
        restore(action, id);
        break;
      case 'page':
        c.num = Number(id);
        paintResults();
        $('#results').focus({ preventScroll: true });
        $('#results').scrollIntoView({ block: 'start' });
        break;
      case 'compare-mode':
        if (c.comparing) resetComparison();
        else c.comparing = true;
        paintResults();
        restore(action);
        break;
      case 'compare-with':
        closeModal();
        if (
          c.page === 'sources' ||
          !c.pool.some((r) => r.id !== id) ||
          !c.pool.some((r) => r.id === id) ||
          c.view === 'changes'
        ) {
          history.replaceState(null, '', '#explore');
          route();
        }
        c.comparing = true;
        c.selection = [id];
        c.view = 'reports';
        c.num = 1;
        c.filters = { q: '' };
        if (
          c.page === 'explore' &&
          c.allGroups.find((g) => g.name === c.byId.get(id).protocol).rows.length > 1
        )
          c.filters.protocol = c.byId.get(id).protocol;
        render();
        $('#results').scrollIntoView();
        break;
      case 'choose':
        choose(id);
        break;
      case 'pair':
        c.selection = [record, id].sort((a, b) => c.byId.get(a).date.localeCompare(c.byId.get(b).date));
        c.comparing = true;
        openModal('compare');
        paintResults();
        break;
      case 'compare':
        if (c.selection.length === 2) openModal('compare');
        break;
      case 'swap':
        c.selection.reverse();
        openModal('compare');
        break;
      case 'compare-done':
        resetComparison();
        paintResults();
        closeModal();
        break;
      case 'mark-read':
        c.prefs.seen =
          c.changes
            .map((e) => e.at)
            .sort()
            .at(-1) || '';
        persist();
        paintResults();
        status('Changes marked as read');
        break;
    }
  }
  document.addEventListener('click', (event) => {
    const el = event.target;
    const action = el.closest('[data-act]');
    if (el === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        closeModal();
    }
    if (action) {
      if (!action.disabled) act(action.dataset.act, action.dataset.id || '');
      return;
    }
    const anchor = el.closest('a');
    if (anchor) {
      if (anchor.classList.contains('skip')) {
        event.preventDefault();
        main.focus();
        return;
      }
      if (anchor.hash && anchor.hash === location.hash && anchor.origin === location.origin) {
        event.preventDefault();
        route();
      }
      return;
    }
    const row = el.closest('[data-row]');
    const protocol = el.closest('[data-protocol]');
    if (row && !window.getSelection()?.toString()) {
      row.querySelector('.project-name')?.focus({ preventScroll: true });
      act(c.comparing ? 'choose' : 'detail', row.dataset.row);
    } else if (protocol) location.hash = '#protocol?name=' + encodeURIComponent(protocol.dataset.protocol);
  });
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (el.id === 'query') {
      c.filters.q = el.value;
      c.num = 1;
      paintResults();
    }
    if (el.id === 'picker') filterPicker(el.value);
  });
  main.addEventListener('change', (event) => {
    const { name, value } = event.target;
    if (!name) return;
    if (name === 'year') {
      if (value === 'range') {
        render();
        openModal('filters');
        return;
      }
      c.filters.from = value && value + '-01-01';
      c.filters.to = value && value + '-12-31';
    } else if (name === 'order') {
      c.sort = value === 'firm' || value === 'protocol' ? value : 'date';
      c.dir = value ? 'asc' : 'desc';
    } else c.filters[name] = value;
    c.num = 1;
    render();
    main.querySelector('select[name="' + name + '"]')?.focus({ preventScroll: true });
  });
  dialog.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    if (form.get('from') && form.get('to') && form.get('from') > form.get('to')) {
      $('.validation').textContent = 'Choose an end date on or after the start date.';
      return;
    }
    c.filters = {
      q: c.filters.q,
      ref: c.filters.ref,
      ...Object.fromEntries(form.entries()),
      code: form.has('code'),
      attention: form.has('attention'),
    };
    c.num = 1;
    closeModal();
    render();
    restore('filters');
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeModal();
  });
  window.addEventListener('keydown', (event) => {
    if (
      dialog.open ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.target.matches('input,select,textarea')
    )
      return;
    if (event.key === '/' && $('#query')) {
      event.preventDefault();
      $('#query').focus();
    }
    if (event.key === 'Escape' && c.comparing) {
      resetComparison();
      paintResults();
    }
  });
  narrowSearch.addEventListener('change', (e) => {
    c.compact = e.matches;
    if ($('#query'))
      $('#query').placeholder = e.matches
        ? 'Search audits…'
        : 'Search by protocol, firm, scope, or commit…';
  });
  window.addEventListener('hashchange', () => route());
  window.addEventListener('storage', (e) => {
    if (e.key === key || e.key === null) {
      Object.assign(c, readPrefs(list));
      render();
      if (dialog.open) renderDialog();
    }
  });
  $('#footer').innerHTML = footer;
  route(true);
}
fetch('./registry.json', { credentials: 'same-origin' })
  .then((res) => {
    if (!res.ok) throw Error('Registry unavailable');
    return res.json();
  })
  .then(verifyLinks)
  .then(init)
  .catch((error) => {
    console.error(error);
    main.innerHTML = empty(
      'cloud-off',
      'Registry unavailable',
      'The audit snapshot could not be loaded. Your bookmarks are unchanged.',
      button('retry', 'Reload', 'refresh-cw', 'btn primary')
    );
    main.querySelector('[data-act="retry"]').addEventListener('click', () => location.reload());
  });
