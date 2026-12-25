import { fmt, health, eventNames, sharedReferences } from './model.js';
import {
  html,
  icon,
  button,
  mini,
  logo,
  networks,
  toggleWatch,
  saveButton,
  dateText,
  empty,
  select,
  copyButton,
  sectionLabel,
} from './ui.js';

export const pageSize = 15;
export const nav = [
  ['explore', 'Explorer', 'compass'],
  ['watchlist', 'Watchlist', 'bell'],
  ['saved', 'Saved', 'bookmark'],
  ['sources', 'Sources', 'database'],
];
export function header(c) {
  const dark = c.prefs.theme === 'dark';
  const viewed = c.page === 'protocol' ? 'explore' : c.page;
  return html`<div class="frame topbar">
    <a class="brand" href="#explore" aria-label="Audit Atlas home"><img width="36" height="36" src="./assets/logo.svg" alt="">Audit Atlas</a>
    <nav aria-label="Main">${nav.map(
      ([key, title, glyph]) => html`
      <a href="#${key}" ${key === viewed ? html`aria-current="page"` : ''}>${icon(glyph, 18)}${title}${key === 'watchlist' && c.unread ? html`<span aria-label="Unread changes" class="unread"></span>` : ''}</a>`
    )}</nav>
    <div class="utility"><a class="fresh ${c.issues ? 'caution' : ''}" href="#sources"><span class="dot"></span>${c.issues ? 'Check sources' : html`<span>Checked ${fmt(c.checked)}</span>`}</a>
      ${mini('help', 'About Audit Atlas', 'circle-question-mark')}${mini('theme', dark ? 'Use light theme' : 'Use dark theme', dark ? 'sun' : 'moon')}</div>
    </div>${c.local ? '' : html`<div class="banner">Storage is unavailable. Saves will last only for this tab.</div>`}`;
}
export const footer = html`<div class="frame foot"><span>Audit Atlas <span class="middot">·</span> SecurityAuditSearch</span>
  <span>Audits cover specific code and dates. They don’t guarantee safety.</span>
  ${button('help', 'About the data', null, 'plain')}</div>`;

export function filters(c) {
  const f = c.filters;
  const yr =
    f.from &&
    f.to &&
    f.from.slice(0, 4) === f.to.slice(0, 4) &&
    f.from.endsWith('-01-01') &&
    f.to.endsWith('-12-31')
      ? f.from.slice(0, 4)
      : f.from || f.to
        ? 'range'
        : '';
  const more = [f.kind, f.code, f.attention, f.protocol, f.source].filter(Boolean).length;
  return html`<div class="searchbar">
    <div class="search">${icon('search', 22)}<input type="search" id="query" autocomplete="off" spellcheck="false" maxlength="160"
      aria-label="Search audits" placeholder="${c.compact ? 'Search audits…' : 'Search by protocol, firm, scope, or commit…'}" value="${f.q}">
      <span id="search-extra">${clearSearch(f.q)}</span>
    </div>
    <div class="quick-filters">
      ${select('firm', 'Audit firm', 'building-2', c.facets.firm, f.firm, 'quick firm')}
      ${select('network', 'Ecosystem', 'layers', c.facets.network, f.network, 'quick chain')}
      ${select('year', 'Date', 'calendar-days', [...c.facets.year, ['range', 'Custom range']], yr, 'quick date')}
    </div>
    <button type="button" data-act="filters" class="filters-btn ${more ? 'applied' : ''}" aria-label="All filters">${icon('sliders-horizontal', 18)}<span>Filters</span>${more ? html`<b>${more}</b>` : ''}</button>
  </div>`;
}
export const clearSearch = (query) =>
  query ? mini('clear-search', 'Clear search', 'x') : html`<kbd>/</kbd>`;

export function intro(c) {
  const { page, prefs, data } = c;
  const count = data.reports.length;
  if (page === 'sources') return '';
  if (page === 'explore')
    return html`
    <section class="hero" aria-labelledby="view-title"><div class="frame">
      <div class="hero-copy"><h1 id="view-title">Audit explorer</h1>
        <p class="stats"><span><b>${count}</b> reports</span><span><b>${c.facets.protocol.length}</b> protocols</span><span><b>${c.facets.firm.length}</b> audit firms</span></p>
      </div>${filters(c)}</div></section>`;
  if (page === 'protocol') {
    const group = c.allGroups.find((g) => g.name === c.protocol);
    return html`<div class="frame smallhead">
      <a class="back" href="#explore?view=protocols">${icon('chevron-left', 16)} Protocols</a>
      <div class="heading"><div class="title-logo">${logo(group.name)}<div><h1 id="view-title">${group.name}</h1>
      <p>${group.rows.length} ${group.rows.length === 1 ? 'report' : 'reports'} · ${group.firms.length} audit ${group.firms.length === 1 ? 'firm' : 'firms'} · Latest ${fmt(group.latest.date)}</p></div></div>
      ${toggleWatch(group.name, prefs)}</div>${filters(c)}</div>`;
  }
  const watch = page === 'watchlist';
  const has = watch ? prefs.watch.length : prefs.saved.length;
  return html`<div class="frame smallhead"><div class="heading"><div>
    <h1 id="view-title">${watch ? 'Watchlist' : 'Saved reports'}</h1>
    <p>${watch ? 'Follow protocols and see registry changes after each refresh.' : 'Bookmarks and pins are stored in this browser.'}</p>
  </div>${watch && has ? button('manage', 'Manage watchlist', 'settings-2') : ''}</div>
  ${
    watch && has
      ? html`<div class="followed">${prefs.watch.map((p) => html`<button class="follow-chip ${c.filters.protocol === p ? 'active' : ''}" data-act="follow-filter" data-id="${p}" aria-pressed="${String(c.filters.protocol === p)}">${logo(p, true)}${p}</button>`)}
    ${mini('manage', 'Watch another protocol', 'plus')}</div>`
      : ''
  }
  ${has && c.view !== 'changes' ? filters(c) : ''}</div>`;
}

export function chips(c) {
  const labels = {
    source: 'Source',
    protocol: 'Protocol',
    firm: 'Firm',
    network: 'Ecosystem',
    kind: 'Review',
    from: 'From',
    to: 'To',
    code: 'Code reference',
    attention: 'Link attention',
    ref: 'Code',
  };
  const active = Object.entries(c.filters).filter(([k, v]) => labels[k] && v);
  return active.length
    ? html`<div class="chips">${active.map(
        ([k, v]) => html`
    <button data-act="reset-one" data-id="${k}" class="chip">${labels[k]}${typeof v === 'string' ? ' · ' + (k === 'ref' ? v.slice(0, 8) : k === 'source' ? c.sources.get(v).name : v) : ''} ${icon('x', 14)}</button>`
      )}
    ${button('reset', 'Clear all', null, 'plain')}</div>`
    : '';
}
function tab(key, which, title, symbol, n) {
  return html`<button class="tab" data-act="view" data-id="${key}" aria-pressed="${String(key === which)}">${icon(symbol, 17)}${sectionLabel(title, n)}</button>`;
}
function trail(c) {
  if (!c.protocol) return '';
  const shared = sharedReferences(c.pool);
  if (!shared.length) return '';
  return html`<details class="trail" ${c.filters.ref ? 'open' : ''}>
    <summary>${icon('git-branch', 17)} Shared code references <span class="count">${shared.length}</span>${icon('chevron-down', 16)}</summary>
    <p class="muted">Select a reference to find reports that cite it. Short prefixes can match different commits. Check the repository and role in each report.</p>
    <div class="chips">${shared.map((item) => html`<button data-act="reference" data-id="${item.sha}" aria-pressed="${String(c.filters.ref === item.sha)}" title="${item.sha}" class="ref-chip">${icon('git-commit-horizontal', 16)}<code>${item.sha.slice(0, 8)}</code><span class="count">${item.count}</span></button>`)}</div>
    </details>`;
}
function toolbar(c) {
  const { view, rows, page } = c;
  const multiple = page === 'explore' || page === 'watchlist';
  return html`<div class="toolbar">
    ${
      multiple
        ? html`<div class="tabs" role="group" aria-label="Results view">
      ${tab('reports', view, 'Reports', 'file-text', rows.length)}
      ${page === 'explore' ? tab('protocols', view, 'Protocols', 'boxes', c.groups.length) : tab('changes', view, 'Changes', 'activity', c.changes.length)}
    </div>`
        : html`<h2>${sectionLabel(page === 'protocol' ? 'Audit timeline' : 'Reports', rows.length)}</h2>`
    }
    <div class="actions">
    ${
      view === 'changes'
        ? button('mark-read', 'Mark as read', 'check-check', 'btn', '', c.unread ? '' : 'disabled')
        : html`
      ${view === 'reports' ? button('compare-mode', c.comparing ? 'Cancel' : 'Compare', c.comparing ? 'x' : 'git-compare', 'btn ' + (c.comparing ? 'tinted' : ''), '', !c.comparing && c.pool.length < 2 ? 'disabled' : '') : ''}
      ${button('export', 'Export', 'download', 'btn', '', rows.length ? '' : 'disabled')}`
    }
    </div>
  </div>`;
}

function sortHead(c, key, label, cl = '') {
  const current = c.sort === key;
  return html`<th class="${cl}" scope="col" ${current ? html`aria-sort="${c.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>
    <button data-act="sort" data-id="${key}" title="Sort by ${label}">${label}${icon(!current ? 'chevrons-up-down' : c.dir === 'asc' ? 'chevron-up' : 'chevron-down', 15)}</button></th>`;
}
function reportRow(c, r) {
  const { comparing, prefs, selection } = c;
  const selected = selection.includes(r.id);
  const chosen = html`<input type="checkbox" data-act="choose" data-id="${r.id}" aria-label="Compare ${r.protocol} ${r.title} ${r.firm} ${r.date}" ${selected ? 'checked' : ''}>`;
  const pinned = prefs.pinned.includes(r.id);
  const ref = r.refs.find((item) => !item.label.toLowerCase().includes('base')) || r.refs[0];
  const statuses = health(r);
  const path = r.links.find((x) => x.status === 'current' && !x.stale) || r.links[0];
  return html`<tr class="report-row ${comparing && selected ? 'chosen' : ''}" data-row="${r.id}">
    <td class="project-cell"><div class="project-wrap">
      ${comparing ? chosen : logo(r.protocol)}
      <button class="project-name" data-act="detail" data-id="${r.id}">
      <strong>${r.protocol}${statuses !== 'Checked' ? html`<span class="needs" title="${statuses}">${icon('triangle-alert', 15)}<span class="sr-only">${statuses}</span></span>` : ''}</strong>
      <span class="subtitle">${r.title}</span>${c.protocol && r.version && !r.title.includes(r.version) ? html`<span class="version">${r.version}</span>` : ''}</button></div></td>
    <td class="firm-cell">${r.firm}</td>
    <td class="chain-cell">${networks(r.networks, true)}</td>
    <td class="ref-cell">${ref ? html`<div class="ref-line">${copyButton(ref)}${r.refs.length > 1 ? html`<span class="extra" title="More code references in details">+${r.refs.length - 1}</span>` : ''}</div>` : html`<span class="sub">Unknown</span>`}</td>
    <td class="date-cell">${dateText(r)}</td>
    <td class="row-actions"><div>
      <a class="pdf" target="_blank" rel="noopener noreferrer" href="${path.url}" aria-label="Open ${r.protocol} ${r.title} PDF in a new tab" title="Open original PDF">${icon('file-text', 16)}<span>PDF</span></a>
      ${c.page === 'saved' ? mini('pin', (pinned ? 'Unpin ' : 'Pin ') + r.protocol + ' ' + r.title, 'pin', r.id, pinned) : ''}
      ${saveButton(r, prefs)}
    </div></td>
  </tr>`;
}
function reportTable(c, shown) {
  return html`<div class="table-shell ${c.page === 'saved' ? 'has-pins' : ''}"><table class="reports">
    <caption class="sr-only">Audit reports. Select a protocol name to inspect scope, date provenance and history.</caption>
    <thead><tr>${sortHead(c, 'protocol', 'Protocol & scope', 'project-cell')}
    ${sortHead(c, 'firm', 'Audit firm', 'firm-cell')}${sortHead(c, 'network', 'Ecosystem', 'chain-cell')}
    <th class="ref-cell" scope="col">Code reference</th>
    ${sortHead(c, 'date', 'Date', 'date-cell')}<th class="row-actions" scope="col"><span class="sr-only">Actions</span></th>
    </tr></thead>
    <tbody>${shown.map((row, i) => {
      const year = row.date.slice(0, 4);
      const divide = c.protocol && c.sort === 'date' && year !== shown[i - 1]?.date.slice(0, 4);
      return html`${divide ? html`<tr class="year"><th colspan="6" scope="rowgroup">${year}</th></tr>` : ''}${reportRow(c, row)}`;
    })}</tbody></table></div>`;
}
function protocolTable(c, shown) {
  return html`<div class="table-shell"><table class="protocol-list">
    <caption class="sr-only">Protocols grouped by matching audits</caption>
    <thead><tr><th>Protocol</th><th>Reports</th><th>Firms</th><th>Latest matching scope</th><th>Latest date</th><th>Watch</th></tr></thead>
    <tbody>${shown.map(
      (g) => html`<tr data-protocol="${g.name}">
      <td><a class="group-link" href="#protocol?name=${encodeURIComponent(g.name)}">${logo(g.name)}${g.name}</a></td>
      <td>${g.rows.length}<span class="mobile"> reports</span></td><td>${g.firms.length}<span class="mobile"> firms</span></td>
      <td>${g.latest.title}</td><td>${fmt(g.latest.date)}</td><td>${toggleWatch(g.name, c.prefs, true)}</td>
    </tr>`
    )}</tbody></table></div>`;
}
export function eventList(c, events) {
  return html`<ul class="events">${events.map((event) => {
    const r = c.byId.get(event.record);
    return html`<li><span class="event-icon">${icon(event.kind === 'failure' ? 'triangle-alert' : 'activity')}</span><div>
      <b>${eventNames[event.kind]}</b> · ${c.sources.get(event.source)?.name || r?.protocol}
      <div>${r ? button('detail', r.protocol + ' · ' + r.title, null, 'plain', r.id) : event.reason}</div>
      ${event.path ? html`<code>${event.before?.slice(0, 8) || 'No file'} / ${event.after?.slice(0, 8) || 'No file'}</code>` : ''}
      </div><time datetime="${event.at}">${fmt(event.at)} · ${event.at.slice(11, 16)} UTC</time></li>`;
  })}</ul>`;
}
function pager(c, n) {
  const pages = Math.ceil(n / pageSize);
  if (pages < 2) return '';
  const numbers = [...new Set([1, c.num - 1, c.num, c.num + 1, pages])].filter((p) => p >= 1 && p <= pages);
  return html`<div class="pager"><span>${(c.num - 1) * pageSize + 1}–${Math.min(n, c.num * pageSize)} of ${n}</span>
    <div>
    ${button('page', '', 'chevron-left', 'page', c.num - 1, html`aria-label="Previous page" ${c.num === 1 ? 'disabled' : ''}`)}
    ${numbers.map((p, i) => html`${i > 0 && p - numbers[i - 1] > 1 ? html`<span>…</span>` : ''}<button data-act="page" data-id="${p}" class="page" ${p === c.num ? html`aria-current="page"` : ''}>${p}</button>`)}
    ${button('page', '', 'chevron-right', 'page', c.num + 1, html`aria-label="Next page" ${c.num === pages ? 'disabled' : ''}`)}
  </div></div>`;
}

export function selectionBar(c) {
  if (!c.comparing) return '';
  return html`<div class="compare-bar" aria-label="Comparison selection">
    <div><strong>${c.selection.length} of 2 selected</strong>
    <span>${
      c.selection.length
        ? c.selection.map((id) => {
            const r = c.byId.get(id);
            return button('choose', r.protocol + ' · ' + r.title, 'x', 'chip', id);
          })
        : 'Choose two reports. You can change filters between selections.'
    }</span></div>
    ${button('compare', 'Compare scope', 'git-compare', 'btn primary', '', c.selection.length === 2 ? '' : 'disabled')}</div>`;
}
export function results(c) {
  const standalone = c.page === 'saved' || c.page === 'watchlist';
  if (standalone && !c.pool.length) {
    if (c.page === 'saved')
      return empty(
        'bookmark',
        'No saved reports',
        'Use the bookmark on a report to keep it here. Pin the ones you return to most.',
        html`<a class="btn primary" href="#explore">Explore audits</a>`
      );
    return empty(
      'bell',
      'Choose protocols to follow',
      'See their reports together and track additions, revisions, and removed links on this device.',
      button('manage', 'Watch protocols', 'plus', 'btn primary')
    );
  }
  const items = c.view === 'protocols' ? c.groups : c.view === 'changes' ? c.changes : c.rows;
  const shown = items.slice((c.num - 1) * pageSize, c.num * pageSize);
  const changing = c.view === 'changes';
  return html`${trail(c)}${!changing ? chips(c) : ''}${toolbar(c)}
    ${c.comparing ? selectionBar(c) : ''}
    ${
      c.view === 'reports' && items.length
        ? html`<div class="small-sort">${select(
            'order',
            'Newest first',
            'list-filter',
            [
              ['asc', 'Oldest first'],
              ['firm', 'Audit firm'],
              ['protocol', 'Protocol'],
            ],
            c.sort === 'date' ? (c.dir === 'desc' ? '' : 'asc') : c.sort
          )}</div>`
        : ''
    }
    ${
      !shown.length
        ? changing
          ? empty(
              'activity',
              'No changes recorded',
              'Changes appear here after a registry refresh detects an update to a watched protocol.',
              button('view', 'See watched reports', null, 'btn', 'reports')
            )
          : empty(
              'search-x',
              'No matching reports',
              'Try fewer keywords or remove a filter.',
              button('reset', 'Clear search and filters', 'rotate-ccw', 'btn')
            )
        : changing
          ? eventList(c, shown)
          : c.view === 'protocols'
            ? protocolTable(c, shown)
            : reportTable(c, shown)
    }
    ${pager(c, items.length)}`;
}
