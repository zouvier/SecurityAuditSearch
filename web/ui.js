import { protocols, ecosystems } from './marks.js';
import { fmt, health, dateNames } from './model.js';

// Dynamic values are escaped by default. Only other rendered fragments can introduce markup.
class Markup {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}
function escape(value) {
  if (value instanceof Markup) return value.value;
  if (Array.isArray(value)) return value.map(escape).join('');
  if (value == null || value === false) return '';
  return String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
}
export function html(strings, ...args) {
  return new Markup(strings.reduce((out, str, i) => out + str + escape(args[i]), ''));
}
export const icon = (name, size = 18) =>
  html`<svg class="icon" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#${name}"></use></svg>`;
export const button = (a, label, symbol, cl = 'btn', id = '', extra = '') =>
  html`<button class="${cl}" type="button" data-act="${a}" data-id="${id}" ${extra}>${symbol && icon(symbol)}${label}</button>`;
export const mini = (a, label, symbol, id = '', active = null, extra = '') =>
  html`<button type="button" class="icon-btn ${active ? 'active' : ''} ${extra}" data-act="${a}" data-id="${id}" title="${label}" aria-label="${label}" ${active == null ? '' : html`aria-pressed="${String(active)}"`}>${icon(symbol, 19)}</button>`;
export const external = (url, label, cl = 'link', symbol = 'file-text') =>
  html`<a class="${cl}" href="${url}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${symbol && icon(symbol, 17)}${label}<span class="sr-only"> (opens in new tab)</span></a>`;
export const field = (label, body, cl = '') =>
  html`<div class="field ${cl}"><dt>${label}</dt><dd>${body || 'Not documented'}</dd></div>`;
export const tags = (items) =>
  html`<div class="tags">${items.map((x) => html`<span class="tag">${x}</span>`)}</div>`;

export function logo(name, small = false) {
  const src = protocols[name];
  const initial = name
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 2)
    .toUpperCase();
  return html`<span class="logo ${small ? 'small' : ''} ${src ? '' : 'monogram'}" data-brand="${name}" aria-hidden="true">${
    src ? html`<img src="./assets/brands/${src}" alt="" width="36" height="36">` : initial
  }</span>`;
}
export function network(name) {
  const mark = ecosystems[name];
  return html`<span class="network">${
    mark
      ? html`<img src="./assets/brands/${mark}" alt="" width="16" height="16">`
      : name === 'EVM'
        ? html`<svg width="15" height="17" viewBox="0 0 16 20" aria-hidden="true">
      <path fill="#6378c9" d="M8 0 1.8 10 8 13.5z"/><path fill="#404f91" d="m8 0 6.2 10L8 13.5z"/>
      <path fill="#9eace3" d="M1.8 11.3 8 15v5z"/><path fill="#4d60b5" d="M14.2 11.3 8 15v5z"/></svg>`
        : icon(name === 'Web' ? 'globe' : 'monitor', 15)
  }${name}</span>`;
}
export function networks(items, short = false) {
  if (!items.length) return html`<span class="sub">Unknown</span>`;
  return html`<span class="networks">${(short ? items.slice(0, 1) : items).map(network)}
    ${short && items.length > 1 ? html`<span class="extra" title="${items.slice(1).join(', ')}">+${items.length - 1}</span>` : ''}</span>`;
}
export const toggleWatch = (name, prefs, compact = false) => {
  const active = prefs.watch.includes(name);
  return compact
    ? mini(
        'watch',
        (active ? 'Unwatch ' : 'Watch ') + name,
        active ? 'bell-ring' : 'bell-plus',
        name,
        active
      )
    : html`<button class="btn ${active ? 'tinted' : ''}" data-act="watch" data-id="${name}" aria-pressed="${String(active)}" aria-label="${active ? 'Watching ' + name + ' · stop watching' : 'Watch ' + name}">${icon(active ? 'bell-ring' : 'bell-plus', 17)}${active ? 'Watching' : 'Watch'}</button>`;
};
export const saveButton = (r, prefs) => {
  const active = prefs.saved.includes(r.id);
  return mini(
    'save',
    (active ? 'Remove from saved' : 'Save report') + ' · ' + r.protocol + ' ' + r.title,
    'bookmark',
    r.id,
    active,
    'save-btn'
  );
};
export const dateText = (
  row
) => html`<time datetime="${row.date}" title="${dateNames[row.dateKind]}">${fmt(row.date)}</time>
  ${row.dateKind === 'report' ? '' : html`<span class="date-kind">${row.dateKind === 'completion' ? 'Completion' : dateNames[row.dateKind]}</span>`}`;
export const statusPill = (row) => {
  const value = health(row);
  return html`<span class="flag ${value === 'Checked' ? 'good' : 'warn'}">${icon(value === 'Checked' ? 'circle-check' : 'triangle-alert', 15)}${value}</span>`;
};
export const empty = (symbol, title, description, action) =>
  html`<div class="empty"><span class="empty-icon">${icon(symbol, 26)}</span><h2>${title}</h2><p>${description}</p>${action}</div>`;
export function options(values, current, placeholder = 'All') {
  const pairs = values.map((v) => (Array.isArray(v) ? v : [v, v]));
  return [['', placeholder], ...pairs].map(
    ([val, label]) => html`<option value="${val}" ${current === val ? 'selected' : ''}>${label}</option>`
  );
}
export const select = (name, placeholder, symbol, values, current, cl = '') =>
  html`<div class="select ${cl} ${current ? 'applied' : ''}">
    ${symbol && icon(symbol, 17)}<select name="${name}" aria-label="${placeholder}">${options(values, current, placeholder)}</select>${icon('chevron-down', 15)}
  </div>`;
export const copyButton = (ref) =>
  html`<button type="button" data-act="copy" data-id="${ref.sha}" class="ref" aria-label="Copy code reference ${ref.sha.slice(0, 8)} · ${ref.label}" title="${ref.label} · Copy ${ref.sha}">${icon('git-commit-horizontal', 16)}<code>${ref.sha.slice(0, 8)}</code></button>`;
export const sectionLabel = (label, count) =>
  html`<span>${label}</span> <span class="count">${count}</span>`;
